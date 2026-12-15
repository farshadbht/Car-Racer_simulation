import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

import { CAR_ORDER, CAR_SPECS, PAINT_OPTIONS } from './carSpecs';
import { buildCarModel, CarModelRig } from './carModels';
import { buildCityWorld, CityWorldHandle, getDistrictAt, getDistrictLabel } from './cityWorld';
import { createProceduralTextures, ProceduralTexturePack } from './proceduralTextures';
import { WetShaderUniforms } from './wetSurfaceShader';
import { createSkyAndWeatherSystem, SkyWeatherSystem, SpeedBlurShader } from './skyWeather';
import { createCityMovieTour, MovieTourRig } from './movieTour';
import { OpenWorldEventsManager, CIRCUIT_EVENTS } from './openWorldEvents';
import { createInitialVehicleState, InputState, stepVehiclePhysics, VehicleState } from './physics';
import { ProceduralAudioEngine } from './audioEngine';
import { CameraMode, CarId, HudTelemetry, WeatherPreset } from './types';

// Pre-allocated scratch math helpers (zero GC inside render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _dummy = new THREE.Object3D();

const RAIN_COUNT = 900;
const SKID_MAX = 320;
const PARTICLE_MAX = 160;

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  isSpark: boolean;
}

export class GameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private speedBlurPass: ShaderPass | null = null;
  private isSoftwareGl: boolean;

  private textures: ProceduralTexturePack;
  private wetUniforms: WetShaderUniforms = {
    uTime: { value: 0 },
    uRainIntensity: { value: 0.55 },
    uFxEnabled: { value: 1 },
    uCarPos: { value: new THREE.Vector3(0, 0, -35) },
    uCarFwd: { value: new THREE.Vector3(0, 0, 1) },
    uCarRight: { value: new THREE.Vector3(1, 0, 0) },
    uBrakeGlow: { value: 0.35 },
  };
  private city: CityWorldHandle;
  private skyWeather: SkyWeatherSystem;
  private movieTour: MovieTourRig;
  private events: OpenWorldEventsManager;
  private audio = new ProceduralAudioEngine();

  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private carRigs = new Map<CarId, CarModelRig>();
  private carColors = new Map<CarId, string>();
  private activeCarId: CarId = 'valkyrie';
  private cameraMode: CameraMode = 'chase';
  private bigBudgetFx = true;
  private weatherPreset: WeatherPreset = 'auto';
  private rainIntensity = 0.55;
  private inStartMenu = true;
  private tourActive = false;
  private tourElapsed = 0;
  private menuOrbitAngle = 0.72;
  private prevTrafficMinDist = 999;

  private vehicle: VehicleState = createInitialVehicleState();
  private input: InputState = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    handbrake: false,
    boost: false,
  };

  // Camera smoothing state
  private camPos = new THREE.Vector3(0, 4.2, -45);
  private camLook = new THREE.Vector3(0, 1.4, -20);
  private orbitYawOffset = 0.45;
  private orbitPitch = 0.24;
  private isPointerDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private cameraShake = 0;

  // Instanced rain streaks
  private rainMesh: THREE.InstancedMesh;
  private rainMat: THREE.MeshBasicMaterial;
  private rainOffsets = new Float32Array(RAIN_COUNT * 3);
  private rainSpeeds = new Float32Array(RAIN_COUNT);

  // Instanced skid marks ring buffer
  private skidMesh: THREE.InstancedMesh;
  private skidCursor = 0;
  private skidTimer = 0;

  // Instanced spray & spark particles
  private particleMesh: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];

  private clock = new THREE.Clock();
  private physicsAccum = 0;
  private hudAccum = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private frameId = 0;
  private disposed = false;
  private contextLost = false;
  private onTelemetry: (t: HudTelemetry) => void;

  private envTex: THREE.Texture;

  constructor(container: HTMLElement, onTelemetry: (t: HudTelemetry) => void) {
    this.container = container;
    this.onTelemetry = onTelemetry;

    // 1. Software-WebGL Detection (threejs skill §2.1)
    this.isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    // 2. Renderer Configuration (ACES Filmic + controlled exposure, 1.25x DPR cap for crisp 50-60 FPS)
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.86;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.25));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    // 3. Scene, Dark Indigo Fog & Controlled Environment Reflection
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x040712);
    this.scene.fog = new THREE.FogExp2(0x040712, 0.0011);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.22;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      64,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.2,
      1100,
    );

    // 4. Warm/Cool Night Lighting Rig (kept moody so asphalt stays dark & crisp)
    this.hemiLight = new THREE.HemisphereLight(0x1e3a6e, 0x05070e, 0.38);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xbfd7f5, 0.78);
    this.keyLight.position.set(40, 75, 35);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(512, 512);
    this.keyLight.shadow.radius = 2.2;
    const d = 40;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.near = 5;
    this.keyLight.shadow.camera.far = 175;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    // 5. Procedural Textures, City World, Evolving Sky & Events
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.textures = createProceduralTextures(maxAniso);
    this.skyWeather = createSkyAndWeatherSystem(this.scene, this.textures.softGlowMap);
    this.movieTour = createCityMovieTour();
    this.city = buildCityWorld(this.scene, this.textures, this.wetUniforms);
    this.events = new OpenWorldEventsManager(
      this.scene,
      (kind) => this.audio.playChime(kind),
      (amt) => {
        this.vehicle.boost = Math.min(100, this.vehicle.boost + amt);
      },
    );

    // 6. Build All 4 Procedural Cars Once (only active car enables SpotLights!)
    for (const id of CAR_ORDER) {
      const spec = CAR_SPECS[id];
      const rig = buildCarModel(spec, this.textures.contactShadowMap, id === this.activeCarId && !this.isSoftwareGl);
      rig.root.visible = id === this.activeCarId;
      this.scene.add(rig.root);
      this.carRigs.set(id, rig);
      this.carColors.set(id, spec.defaultColorId);
    }

    // 7. Instanced Thin Low-Contrast Rain Streaks
    const rainGeo = new THREE.BoxGeometry(0.016, 1.25, 0.016);
    this.rainMat = new THREE.MeshBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    this.rainMesh = new THREE.InstancedMesh(rainGeo, this.rainMat, RAIN_COUNT);
    this.rainMesh.frustumCulled = false;
    for (let i = 0; i < RAIN_COUNT; i++) {
      let rx = (Math.random() - 0.5) * 90;
      let rz = (Math.random() - 0.5) * 90;
      if (Math.hypot(rx, rz) < 4) {
        rx += rx >= 0 ? 4 : -4;
        rz += rz >= 0 ? 4 : -4;
      }
      this.rainOffsets[i * 3 + 0] = rx;
      this.rainOffsets[i * 3 + 1] = Math.random() * 44;
      this.rainOffsets[i * 3 + 2] = rz;
      this.rainSpeeds[i] = 34 + Math.random() * 14;
    }
    this.scene.add(this.rainMesh);

    // 8. Instanced Tire Skid Marks
    const skidGeo = new THREE.PlaneGeometry(0.36, 1.3);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      map: this.textures.skidMarkMap,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, SKID_MAX);
    this.skidMesh.frustumCulled = false;
    _dummy.scale.set(0, 0, 0);
    _dummy.updateMatrix();
    for (let i = 0; i < SKID_MAX; i++) {
      this.skidMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.skidMesh);

    // 9. Instanced Tire Spray & Collision Sparks
    const partGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    const partMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.particleMesh = new THREE.InstancedMesh(partGeo, partMat, PARTICLE_MAX);
    this.particleMesh.frustumCulled = false;
    const col = new THREE.Color();
    for (let i = 0; i < PARTICLE_MAX; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.5,
        scale: 1,
        isSpark: false,
      });
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
      this.particleMesh.setColorAt(i, col.setHex(0x93c5fd));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.particleMesh);

    // 10. Post-Processing: Half-Res High-Threshold Soft Bloom & Radial High-Speed Blur
    if (!this.isSoftwareGl) {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2))),
        0.28,
        0.26,
        1.22,
      );
      this.composer.addPass(this.bloomPass);
      this.speedBlurPass = new ShaderPass(SpeedBlurShader);
      this.composer.addPass(this.speedBlurPass);
      this.composer.addPass(new OutputPass());

      this.renderer.compile(this.scene, this.camera);
    }

    // 11. Event Listeners
    this.attachEvents();
    this.syncCarTransform();
    this.snapCamera();
    this.emitTelemetry();

    this.clock.start();
    this.tick();
  }

  private attachEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private detachEvents(): void {
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.emitTelemetry();
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.emitTelemetry();
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
      if (this.bloomPass) {
        this.bloomPass.resolution.set(Math.max(1, Math.floor(w / 2)), Math.max(1, Math.floor(h / 2)));
      }
    }
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.audio.unlock();
    if (this.cameraMode === 'movie') {
      this.isPointerDragging = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.isPointerDragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.orbitYawOffset -= dx * 0.008;
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.005, 0.08, 0.72);
  };

  private handlePointerUp = (): void => {
    this.isPointerDragging = false;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.audio.unlock();

    if (this.inStartMenu) {
      switch (e.code) {
        case 'Enter':
          this.startDrive();
          break;
        case 'Digit1':
          this.selectCar('valkyrie');
          break;
        case 'Digit2':
          this.selectCar('kitsune');
          break;
        case 'Digit3':
          this.selectCar('raijin');
          break;
        case 'Digit4':
          this.selectCar('brawler');
          break;
        case 'Digit5':
          this.selectCar('tempest');
          break;
        case 'KeyV':
          this.cycleWeatherPreset();
          break;
        case 'KeyT':
          this.toggleTourMode();
          break;
        case 'KeyM':
          this.toggleMute();
          break;
      }
      return;
    }

    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.input.throttle = true;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.input.brake = true;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.input.left = true;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.input.right = true;
        break;
      case 'Space':
        e.preventDefault();
        this.input.handbrake = true;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.input.boost = true;
        break;
      case 'KeyC':
        if (this.tourActive) {
          this.setTourActive(false);
        }
        this.cycleCamera();
        break;
      case 'KeyT':
        this.toggleTourMode();
        break;
      case 'KeyV':
        this.cycleWeatherPreset();
        break;
      case 'Escape':
        if (this.tourActive) {
          this.setTourActive(false);
        } else {
          this.openStartMenu();
        }
        break;
      case 'KeyE':
        if (!this.tourActive && this.events.nearbyEvent && !this.events.activeRace) {
          this.startRace(this.events.nearbyEvent.id, false);
        }
        break;
      case 'KeyR':
        this.resetToStreet();
        break;
      case 'KeyG':
        this.toggleBigBudgetFx();
        break;
      case 'KeyM':
        this.toggleMute();
        break;
      case 'Digit1':
        this.selectCar('valkyrie');
        break;
      case 'Digit2':
        this.selectCar('kitsune');
        break;
      case 'Digit3':
        this.selectCar('raijin');
        break;
      case 'Digit4':
        this.selectCar('brawler');
        break;
      case 'Digit5':
        this.selectCar('tempest');
        break;
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.input.throttle = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.input.brake = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.input.left = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.input.right = false;
        break;
      case 'Space':
        this.input.handbrake = false;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.input.boost = false;
        break;
    }
  };

  // Public Controls for HUD & Touch
  public setTouchInput(partial: Partial<InputState>): void {
    this.audio.unlock();
    Object.assign(this.input, partial);
  }

  public selectCar(id: CarId): void {
    if (this.activeCarId === id) return;
    const prev = this.carRigs.get(this.activeCarId);
    const next = this.carRigs.get(id);
    if (prev) {
      prev.root.visible = false;
      prev.headlightLeft.intensity = 0;
      prev.headlightRight.intensity = 0;
    }
    if (next) {
      next.root.visible = true;
      if (!this.isSoftwareGl) {
        next.headlightLeft.intensity = 12;
        next.headlightRight.intensity = 12;
      }
    }
    this.activeCarId = id;
    this.syncCarTransform();
    this.emitTelemetry();
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.emitTelemetry();
  }

  public cycleCamera(): void {
    const order: CameraMode[] = ['chase', 'hood', 'driver', 'movie'];
    const idx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.setCameraMode(order[idx]);
  }

  public setInspectAngle(angle: 'front' | 'back' | 'side' | 'driver'): void {
    if (angle === 'driver') {
      this.setCameraMode('driver');
      return;
    }
    this.cameraMode = 'movie';
    if (angle === 'front') {
      this.orbitYawOffset = Math.PI;
      this.orbitPitch = 0.16;
    } else if (angle === 'back') {
      this.orbitYawOffset = 0;
      this.orbitPitch = 0.18;
    } else {
      this.orbitYawOffset = Math.PI * 0.5;
      this.orbitPitch = 0.14;
    }
    this.emitTelemetry();
  }

  public exportActiveCarGlb(): void {
    const rig = this.carRigs.get(this.activeCarId);
    if (!rig) return;
    const exporter = new GLTFExporter();
    exporter.parse(
      rig.root,
      (result) => {
        if (result instanceof ArrayBuffer) {
          const blob = new Blob([result], { type: 'model/gltf-binary' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${this.activeCarId}_web.glb`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }
      },
      () => {},
      { binary: true },
    );
  }

  public startRace(eventId: string, teleportToStart = true): void {
    this.audio.unlock();
    const def = this.events.startRace(eventId);
    if (def && teleportToStart) {
      this.vehicle.x = def.startX;
      this.vehicle.y = 0;
      this.vehicle.z = def.startZ;
      this.vehicle.yaw = def.startRotY;
      this.vehicle.vx = 0;
      this.vehicle.vz = 0;
      this.vehicle.boost = Math.max(this.vehicle.boost, 65);
      this.syncCarTransform();
      this.snapCamera();
    }
    this.emitTelemetry();
  }

  public cancelRace(): void {
    this.events.cancelRace();
    this.emitTelemetry();
  }

  public teleportToDistrict(district: 'kurogane' | 'akatsuki' | 'minato'): void {
    this.audio.unlock();
    this.events.cancelRace();
    if (district === 'kurogane') {
      this.vehicle.x = -150;
      this.vehicle.z = -180;
      this.vehicle.yaw = Math.PI;
    } else if (district === 'akatsuki') {
      this.vehicle.x = 0;
      this.vehicle.z = 110;
      this.vehicle.yaw = 0;
    } else {
      this.vehicle.x = 450;
      this.vehicle.z = -310;
      this.vehicle.yaw = 0;
    }
    this.vehicle.y = 0;
    this.vehicle.vx = 0;
    this.vehicle.vz = 0;
    this.syncCarTransform();
    this.snapCamera();
    this.emitTelemetry();
  }

  public resetToStreet(): void {
    this.vehicle.x = Math.round(this.vehicle.x / 150) * 150;
    this.vehicle.z = Math.round(this.vehicle.z / 150) * 150;
    this.vehicle.y = 0;
    this.vehicle.vx = 0;
    this.vehicle.vz = 0;
    this.syncCarTransform();
    this.snapCamera();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitTelemetry();
  }

  public startDrive(beginTour = false): void {
    this.audio.unlock();
    this.inStartMenu = false;
    this.tourActive = beginTour;
    this.tourElapsed = 0;
    if (!beginTour) {
      this.snapCamera();
    }
    this.emitTelemetry();
  }

  public openStartMenu(): void {
    this.inStartMenu = true;
    this.tourActive = false;
    this.input.throttle = false;
    this.input.brake = false;
    this.input.left = false;
    this.input.right = false;
    this.input.handbrake = false;
    this.input.boost = false;
    this.vehicle.vx = 0;
    this.vehicle.vz = 0;
    this.vehicle.speedKmh = 0;
    this.emitTelemetry();
  }

  public setCarPaint(colorId: string): void {
    const paint = PAINT_OPTIONS.find((p) => p.id === colorId);
    const rig = this.carRigs.get(this.activeCarId);
    if (!paint || !rig) return;
    rig.setPaintColor(paint.hex);
    this.carColors.set(this.activeCarId, paint.id);
    this.emitTelemetry();
  }

  public setWeatherPreset(preset: WeatherPreset): void {
    this.weatherPreset = preset;
    if (preset !== 'clear' && !this.bigBudgetFx) {
      this.setBigBudgetFx(true);
    }
    this.emitTelemetry();
  }

  public cycleWeatherPreset(): void {
    const order: WeatherPreset[] = ['auto', 'light', 'heavy', 'clear'];
    const next = order[(order.indexOf(this.weatherPreset) + 1) % order.length];
    this.setWeatherPreset(next);
  }

  public toggleTourMode(): void {
    this.setTourActive(!this.tourActive);
  }

  public setTourActive(active: boolean): void {
    this.audio.unlock();
    this.tourActive = active;
    if (active) {
      this.inStartMenu = false;
      this.tourElapsed = 0;
      this.input.throttle = false;
      this.input.brake = false;
      this.input.left = false;
      this.input.right = false;
      this.input.handbrake = false;
      this.input.boost = false;
      this.movieTour.sample(0, this.camPos, this.camLook);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
    } else {
      this.snapCamera();
    }
    this.emitTelemetry();
  }

  public toggleBigBudgetFx(): void {
    this.setBigBudgetFx(!this.bigBudgetFx);
  }

  public setBigBudgetFx(enabled: boolean): void {
    this.bigBudgetFx = enabled;
    this.wetUniforms.uFxEnabled.value = enabled ? 1 : 0;
    this.city.setFxEnabled(enabled);

    if (this.bloomPass) {
      this.bloomPass.enabled = enabled;
    }
    if (this.speedBlurPass) {
      this.speedBlurPass.enabled = enabled;
    }
    if (!this.isSoftwareGl) {
      this.keyLight.castShadow = enabled;
    }
    this.rainMesh.visible = enabled;

    if (!enabled) {
      (this.scene.background as THREE.Color).setHex(0x040712);
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.setHex(0x040712);
        this.scene.fog.density = 0.0008;
      }
      this.hemiLight.color.setHex(0x1e3a6e);
    }
    this.emitTelemetry();
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    scale: number,
    isSpark: boolean,
  ): void {
    for (let i = 0; i < PARTICLE_MAX; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.x = x;
        p.y = y;
        p.z = z;
        p.vx = vx;
        p.vy = vy;
        p.vz = vz;
        p.life = 0;
        p.maxLife = isSpark ? 0.32 + Math.random() * 0.2 : 0.4 + Math.random() * 0.25;
        p.scale = scale;
        p.isSpark = isSpark;
        const col = new THREE.Color(isSpark ? 0xfbbf24 : 0xbae6fd);
        this.particleMesh.setColorAt(i, col);
        if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
        break;
      }
    }
  }

  private laySkidMarks(specWidth: number, specLength: number): void {
    const fwdX = Math.sin(this.vehicle.yaw);
    const fwdZ = Math.cos(this.vehicle.yaw);
    const rightX = Math.cos(this.vehicle.yaw);
    const rightZ = -Math.sin(this.vehicle.yaw);
    const rearZ = -specLength * 0.31;
    const track = specWidth * 0.44;

    for (const side of [-1, 1]) {
      const wx = this.vehicle.x + fwdX * rearZ + rightX * track * side;
      const wz = this.vehicle.z + fwdZ * rearZ + rightZ * track * side;
      _dummy.position.set(wx, this.vehicle.y + 0.03, wz);
      _dummy.rotation.set(0, this.vehicle.yaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.skidMesh.setMatrixAt(this.skidCursor, _dummy.matrix);
      this.skidCursor = (this.skidCursor + 1) % SKID_MAX;
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
  }

  private syncCarTransform(): void {
    const rig = this.carRigs.get(this.activeCarId);
    if (!rig) return;

    rig.root.position.set(this.vehicle.x, this.vehicle.y, this.vehicle.z);
    rig.root.rotation.set(0, this.vehicle.yaw, 0);
    rig.bodyGroup.rotation.set(
      this.vehicle.pitch + this.vehicle.slopePitch,
      0,
      this.vehicle.roll,
    );

    for (const p of rig.frontSteerPivots) {
      p.rotation.y = this.vehicle.steerAngle;
    }
    if (rig.steeringWheelPivot) {
      rig.steeringWheelPivot.rotation.z = -this.vehicle.steerAngle * 1.9;
    }
    if (rig.helmetMesh) {
      rig.helmetMesh.visible = this.cameraMode !== 'driver';
    }
    for (let i = 0; i < rig.wheels.length; i++) {
      // Right-side wheels were rotated PI around Y so spin direction flips
      const spinSign = i % 2 === 1 ? -1 : 1;
      rig.wheels[i].rotation.x = this.vehicle.wheelSpin * spinSign;
    }

    rig.brakeLightMat.emissiveIntensity = this.input.brake || this.input.handbrake ? 2.45 : 1.45;
    const showFlames = this.vehicle.isBoosting;
    for (const f of rig.nitroFlames) {
      f.visible = showFlames;
      if (showFlames) {
        f.scale.set(1, 1, 0.85 + Math.random() * 0.55);
      }
    }
  }

  private snapCamera(): void {
    const fwdX = Math.sin(this.vehicle.yaw);
    const fwdZ = Math.cos(this.vehicle.yaw);
    this.camPos.set(
      this.vehicle.x - fwdX * 9.5,
      this.vehicle.y + 3.4,
      this.vehicle.z - fwdZ * 9.5,
    );
    this.camLook.set(this.vehicle.x + fwdX * 8, this.vehicle.y + 1.3, this.vehicle.z + fwdZ * 8);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  private updateCamera(dt: number): void {
    if (this.tourActive) {
      this.tourElapsed += dt;
      this.movieTour.sample(this.tourElapsed, _v1, _v2);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 58, 4, dt);
      this.camera.updateProjectionMatrix();
      this.camPos.lerp(_v1, Math.min(1, dt * 3.5));
      this.camLook.lerp(_v2, Math.min(1, dt * 4.0));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      return;
    }

    if (this.inStartMenu) {
      this.menuOrbitAngle += dt * 0.24;
      const dist = 6.2;
      _v1.set(
        this.vehicle.x + Math.sin(this.menuOrbitAngle) * dist,
        this.vehicle.y + 1.85,
        this.vehicle.z + Math.cos(this.menuOrbitAngle) * dist,
      );
      _v2.set(this.vehicle.x, this.vehicle.y + 0.72, this.vehicle.z);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 52, 6, dt);
      this.camera.updateProjectionMatrix();
      this.camPos.lerp(_v1, Math.min(1, dt * 6));
      this.camLook.lerp(_v2, Math.min(1, dt * 8));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      return;
    }

    const speedNorm = Math.min(1, this.vehicle.speedKmh / 280);
    const targetFov =
      this.cameraMode === 'movie'
        ? 78 + speedNorm * 10
        : this.cameraMode === 'hood'
          ? 70 + speedNorm * 12
          : this.cameraMode === 'driver'
            ? 66 + speedNorm * 6
            : 62 + speedNorm * 15 + (this.vehicle.isBoosting ? 7 : 0);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
    this.camera.updateProjectionMatrix();

    const fwdX = Math.sin(this.vehicle.yaw);
    const fwdZ = Math.cos(this.vehicle.yaw);
    const rightX = Math.cos(this.vehicle.yaw);
    const rightZ = -Math.sin(this.vehicle.yaw);

    if (this.cameraMode === 'chase') {
      const driftSwing = THREE.MathUtils.clamp(-this.vehicle.driftAngleRad * 3.8, -3.0, 3.0);
      const dist = 8.4 + speedNorm * 1.4;
      _v1.set(
        this.vehicle.x - fwdX * dist + rightX * driftSwing,
        this.vehicle.y + 3.05 + speedNorm * 0.35,
        this.vehicle.z - fwdZ * dist + rightZ * driftSwing,
      );
      _v2.set(this.vehicle.x + fwdX * 10, this.vehicle.y + 1.25, this.vehicle.z + fwdZ * 10);

      this.camPos.x = THREE.MathUtils.damp(this.camPos.x, _v1.x, 10, dt);
      this.camPos.y = THREE.MathUtils.damp(this.camPos.y, _v1.y, 10, dt);
      this.camPos.z = THREE.MathUtils.damp(this.camPos.z, _v1.z, 10, dt);
      this.camLook.x = THREE.MathUtils.damp(this.camLook.x, _v2.x, 14, dt);
      this.camLook.y = THREE.MathUtils.damp(this.camLook.y, _v2.y, 14, dt);
      this.camLook.z = THREE.MathUtils.damp(this.camLook.z, _v2.z, 14, dt);
    } else if (this.cameraMode === 'hood') {
      // Mounted on the hood looking over sculpted fenders & reflections
      this.camPos.set(
        this.vehicle.x + fwdX * 0.56,
        this.vehicle.y + 1.24,
        this.vehicle.z + fwdZ * 0.56,
      );
      this.camLook.set(
        this.vehicle.x + fwdX * 26,
        this.vehicle.y + 1.05 + this.vehicle.slopePitch * 10,
        this.vehicle.z + fwdZ * 26,
      );
    } else if (this.cameraMode === 'driver') {
      // Driver's seat POV: eyes behind steering wheel & hands (+0.36 right offset)
      this.camPos.set(
        this.vehicle.x + rightX * 0.36 - fwdX * 0.34,
        this.vehicle.y + 1.03,
        this.vehicle.z + rightZ * 0.36 - fwdZ * 0.34,
      );
      this.camLook.set(
        this.vehicle.x + rightX * 0.34 + fwdX * 12,
        this.vehicle.y + 0.88 + this.vehicle.slopePitch * 8,
        this.vehicle.z + rightZ * 0.34 + fwdZ * 12,
      );
    } else {
      // Wide Movie View: sweeping 78deg cinematic three-quarter tracking shot
      const velLen = Math.hypot(this.vehicle.vx, this.vehicle.vz);
      const driftAngle = Math.sin(this.wetUniforms.uTime.value * 0.32) * 0.28 + this.orbitYawOffset;
      const trackYaw =
        (velLen > 6 ? Math.atan2(this.vehicle.vx, this.vehicle.vz) : this.vehicle.yaw) +
        driftAngle;
      const dist = 11.4 + speedNorm * 2.2;
      const horiz = Math.cos(this.orbitPitch) * dist;
      const vert = Math.sin(this.orbitPitch) * dist + 0.75;
      _v1.set(
        this.vehicle.x - Math.sin(trackYaw) * horiz,
        this.vehicle.y + vert,
        this.vehicle.z - Math.cos(trackYaw) * horiz,
      );
      _v2.set(
        this.vehicle.x + fwdX * 4.5,
        this.vehicle.y + 1.25,
        this.vehicle.z + fwdZ * 4.5,
      );

      this.camPos.x = THREE.MathUtils.damp(this.camPos.x, _v1.x, 5.2, dt);
      this.camPos.y = THREE.MathUtils.damp(this.camPos.y, _v1.y, 5.2, dt);
      this.camPos.z = THREE.MathUtils.damp(this.camPos.z, _v1.z, 5.2, dt);
      this.camLook.x = THREE.MathUtils.damp(this.camLook.x, _v2.x, 9.5, dt);
      this.camLook.y = THREE.MathUtils.damp(this.camLook.y, _v2.y, 9.5, dt);
      this.camLook.z = THREE.MathUtils.damp(this.camLook.z, _v2.z, 9.5, dt);
    }

    this.camera.position.copy(this.camPos);
    if (this.cameraShake > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake * 0.7;
      this.cameraShake *= Math.exp(-12 * dt);
    }
    this.camera.lookAt(this.camLook);
  }

  private updateRainAndParticles(dt: number): void {
    const cx = this.camera.position.x;
    const cy = this.camera.position.y;
    const cz = this.camera.position.z;

    if (this.bigBudgetFx) {
      const hasRain = this.rainIntensity > 0.05;
      this.rainMesh.visible = hasRain;
      if (hasRain) {
        const activeRainCount = Math.floor(110 + this.rainIntensity * (RAIN_COUNT - 110));
        this.rainMesh.count = activeRainCount;
        this.rainMat.opacity = 0.08 + this.rainIntensity * 0.14;
        const speedBoost = 0.78 + this.rainIntensity * 0.52;
        const windPush = (2.0 + this.rainIntensity * 4.5) * dt;
        const streakStretchY = 0.75 + this.rainIntensity * 0.55;

        for (let i = 0; i < activeRainCount; i++) {
          const idx = i * 3;
          this.rainOffsets[idx + 1] -= this.rainSpeeds[i] * speedBoost * dt;
          this.rainOffsets[idx + 0] -= windPush; // crosswind storm slant
          if (this.rainOffsets[idx + 1] < -4) {
            let rx = (Math.random() - 0.5) * 90;
            let rz = (Math.random() - 0.5) * 90;
            if (Math.hypot(rx, rz) < 4) {
              rx += rx >= 0 ? 4 : -4;
              rz += rz >= 0 ? 4 : -4;
            }
            this.rainOffsets[idx + 1] = 38 + Math.random() * 6;
            this.rainOffsets[idx + 0] = rx;
            this.rainOffsets[idx + 2] = rz;
          }

          _dummy.position.set(
            cx + this.rainOffsets[idx + 0],
            Math.max(0.5, cy - 10 + this.rainOffsets[idx + 1]),
            cz + this.rainOffsets[idx + 2],
          );
          _dummy.rotation.set(0, 0, -0.07 - this.rainIntensity * 0.08);
          _dummy.scale.set(1, streakStretchY, 1);
          _dummy.updateMatrix();
          this.rainMesh.setMatrixAt(i, _dummy.matrix);
        }
        this.rainMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // Tire spray on wet asphalt at speed or during drifts
    const spec = CAR_SPECS[this.activeCarId];
    if (this.vehicle.speedKmh > 65 || (this.vehicle.isDrifting && this.vehicle.speedKmh > 30)) {
      const fwdX = Math.sin(this.vehicle.yaw);
      const fwdZ = Math.cos(this.vehicle.yaw);
      const rightX = Math.cos(this.vehicle.yaw);
      const rightZ = -Math.sin(this.vehicle.yaw);
      const rearZ = -spec.length * 0.34;
      const track = spec.width * 0.44;
      const side = Math.random() < 0.5 ? 1 : -1;

      this.spawnParticle(
        this.vehicle.x + fwdX * rearZ + rightX * track * side,
        this.vehicle.y + 0.18,
        this.vehicle.z + fwdZ * rearZ + rightZ * track * side,
        -fwdX * 3 + (Math.random() - 0.5) * 2.5,
        1.4 + Math.random() * 1.8,
        -fwdZ * 3 + (Math.random() - 0.5) * 2.5,
        this.vehicle.isDrifting ? 1.55 : 0.95,
        false,
      );
    }

    // Skid marks when slipping
    if (this.vehicle.slipRatio > 0.24 && this.vehicle.speedKmh > 25) {
      this.skidTimer += dt;
      if (this.skidTimer > 0.032) {
        this.skidTimer = 0;
        this.laySkidMarks(spec.width, spec.length);
      }
    }

    // Update active particles (skip matrix upload when pool is idle)
    let particlesDirty = false;
    for (let i = 0; i < PARTICLE_MAX; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      particlesDirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _dummy.scale.set(0, 0, 0);
        _dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vy -= 9.5 * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.05, p.y + p.vy * dt);
      p.z += p.vz * dt;

      const s = p.scale * (1 - p.life / p.maxLife);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(p.life * 6, p.life * 4, 0);
      _dummy.scale.set(s, s, s);
      _dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (particlesDirty) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private getWeatherLabel(): string {
    if (!this.bigBudgetFx) return 'Classic Mode';
    if (this.weatherPreset === 'clear') return 'Clear Night';
    if (this.weatherPreset === 'light') return 'Light Rain';
    if (this.weatherPreset === 'heavy') return 'Heavy Storm';
    if (this.rainIntensity < 0.42) return 'Light Rain';
    if (this.rainIntensity < 0.74) return 'Steady Rain';
    return 'Heavy Downpour';
  }

  private emitTelemetry(): void {
    const d = getDistrictAt(this.vehicle.x, this.vehicle.z);
    const activeColor = this.carColors.get(this.activeCarId) ?? CAR_SPECS[this.activeCarId].defaultColorId;
    this.onTelemetry({
      speedKmh: Math.round(this.vehicle.speedKmh),
      rpmNorm: this.vehicle.rpmNorm,
      gear: this.vehicle.gear,
      boost: Math.round(this.vehicle.boost),
      isBoosting: this.vehicle.isBoosting,
      isDrifting: this.vehicle.isDrifting && this.vehicle.speedKmh > 28,
      driftScoreLive: Math.round(
        this.events.activeDriftZone ? this.events.currentZoneDriftPoints : this.events.liveDriftScore,
      ),
      driftMultiplier: this.events.liveDriftMultiplier,
      totalDriftScore: this.events.totalDriftScore,
      bestDriftChain: this.events.bestDriftChain,
      district: d,
      districtLabel: getDistrictLabel(d),
      carId: this.activeCarId,
      carColorId: activeColor,
      cameraMode: this.cameraMode,
      playerX: this.vehicle.x,
      playerZ: this.vehicle.z,
      playerHeading: this.vehicle.yaw,
      activeRace: this.events.activeRace ? { ...this.events.activeRace } : null,
      nearbyEvent: this.events.nearbyEvent ? { ...this.events.nearbyEvent } : null,
      activeDriftZone: this.events.activeDriftZone
        ? {
            name: this.events.activeDriftZone.name,
            targetScore: this.events.activeDriftZone.targetScore,
          }
        : null,
      banner: this.events.banner ? { ...this.events.banner } : null,
      records: {
        bestSpeeds: { ...this.events.records.bestSpeeds },
        bestDrifts: { ...this.events.records.bestDrifts },
        bestRaces: { ...this.events.records.bestRaces },
      },
      audioMuted: this.audio.isMuted(),
      audioUnlocked: this.audio.isUnlocked(),
      contextLost: this.contextLost,
      fps: this.currentFps,
      rainIntensity: this.rainIntensity,
      weatherPreset: this.weatherPreset,
      weatherLabel: this.getWeatherLabel(),
      bigBudgetFx: this.bigBudgetFx,
      inStartMenu: this.inStartMenu,
      tourActive: this.tourActive,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const rawDelta = this.clock.getDelta();
    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    this.wetUniforms.uTime.value += dt;

    if (!this.contextLost) {
      // 120 Hz fixed-timestep physics (paused cleanly during Start Menu or Movie Tour)
      const spec = CAR_SPECS[this.activeCarId];
      if (!this.inStartMenu && !this.tourActive) {
        this.physicsAccum += dt;
        const fixedStep = 1 / 120;
        let steps = 0;
        while (this.physicsAccum >= fixedStep && steps < 8) {
          stepVehiclePhysics(this.vehicle, spec, this.input, this.city.spatialGrid, fixedStep);

          if (this.vehicle.impactStrength > 6) {
            this.cameraShake = Math.min(0.45, this.vehicle.impactStrength * 0.015);
            this.audio.playChime('impact');
            if (this.vehicle.impactStrength > 15) {
              this.events.liveDriftScore = 0;
            }
            for (let s = 0; s < 10; s++) {
              this.spawnParticle(
                this.vehicle.impactX,
                this.vehicle.y + 0.55,
                this.vehicle.impactZ,
                (Math.random() - 0.5) * 14,
                3 + Math.random() * 6,
                (Math.random() - 0.5) * 14,
                0.75,
                true,
              );
            }
          }

          this.events.update(
            fixedStep,
            this.vehicle.x,
            this.vehicle.y,
            this.vehicle.z,
            this.vehicle.speedKmh,
            this.vehicle.isDrifting,
            this.vehicle.driftAngleRad,
          );

          this.physicsAccum -= fixedStep;
          steps++;
        }

        // Check soft collision against moving lane traffic
        const traffic = this.city.trafficCars;
        for (let i = 0; i < traffic.length; i++) {
          const tc = traffic[i];
          const dx = this.vehicle.x - tc.x;
          const dz = this.vehicle.z - tc.z;
          const distSq = dx * dx + dz * dz;
          const minDist = 3.2;
          if (distSq < minDist * minDist && distSq > 0.0001 && this.vehicle.y < 3.5) {
            const dist = Math.sqrt(distSq);
            const nx = dx / dist;
            const nz = dz / dist;
            const pen = minDist - dist;
            this.vehicle.x += nx * pen;
            this.vehicle.z += nz * pen;
            const relSpeed = Math.hypot(this.vehicle.vx, this.vehicle.vz);
            this.vehicle.vx += nx * Math.max(6, relSpeed * 0.35);
            this.vehicle.vz += nz * Math.max(6, relSpeed * 0.35);
            this.vehicle.vx *= 0.82;
            this.vehicle.vz *= 0.82;
            this.cameraShake = Math.max(this.cameraShake, 0.28);
            this.audio.playChime('impact');
          }
        }
      } else {
        this.physicsAccum = 0;
      }

      // Compute rain intensity from chosen WeatherPreset
      const elapsed = this.wetUniforms.uTime.value;
      if (!this.bigBudgetFx) {
        this.rainIntensity = 0.0;
      } else if (this.weatherPreset === 'clear') {
        this.rainIntensity = 0.03;
      } else if (this.weatherPreset === 'light') {
        this.rainIntensity = 0.3;
      } else if (this.weatherPreset === 'heavy') {
        this.rainIntensity = 0.96;
      } else {
        this.rainIntensity = 0.22 + 0.78 * (0.5 - 0.5 * Math.cos(elapsed * 0.14));
      }

      this.wetUniforms.uRainIntensity.value = this.rainIntensity;
      this.wetUniforms.uCarPos.value.set(this.vehicle.x, this.vehicle.y, this.vehicle.z);
      this.wetUniforms.uCarFwd.value.set(Math.sin(this.vehicle.yaw), 0, Math.cos(this.vehicle.yaw));
      this.wetUniforms.uCarRight.value.set(Math.cos(this.vehicle.yaw), 0, -Math.sin(this.vehicle.yaw));
      this.wetUniforms.uBrakeGlow.value = this.input.brake || this.input.handbrake ? 1.0 : 0.35;

      const focusX = this.tourActive ? this.camera.position.x : this.vehicle.x;
      const focusZ = this.tourActive ? this.camera.position.z : this.vehicle.z;

      // Update sky dome, drifting cloud ceiling, building-canyon mist, and atmospheric fog color
      this.skyWeather.update(
        dt,
        elapsed,
        this.rainIntensity,
        focusX,
        focusZ,
        this.bigBudgetFx,
      );
      if (this.bigBudgetFx) {
        if (this.scene.fog instanceof THREE.FogExp2) {
          this.scene.fog.color.copy(this.skyWeather.fogColor);
          this.scene.fog.density = 0.00085 + this.rainIntensity * 0.00065;
        }
        this.hemiLight.color.copy(this.skyWeather.hemiSkyColor);
      }

      // Animate waterfall, lane-following traffic, and sidewalk pedestrians
      this.city.update(dt, elapsed);

      // Shadow key light follows active focus smoothly
      this.keyLight.position.set(focusX + 38, (this.tourActive ? 12 : this.vehicle.y) + 72, focusZ + 32);
      this.keyLight.target.position.set(focusX, this.tourActive ? 4 : this.vehicle.y, focusZ);

      this.syncCarTransform();
      this.updateCamera(dt);
      this.updateRainAndParticles(dt);

      // Subtle high-speed radial edge motion blur (>75 km/h or nitro boost)
      if (this.speedBlurPass) {
        const blurAmt =
          this.bigBudgetFx && !this.tourActive && !this.inStartMenu
            ? THREE.MathUtils.clamp((this.vehicle.speedKmh - 75) / 185, 0, 0.48) +
              (this.vehicle.isBoosting ? 0.16 : 0)
            : 0;
        this.speedBlurPass.uniforms.uBlurStrength.value = blurAmt;
        this.speedBlurPass.uniforms.uBoostGlow.value = this.vehicle.isBoosting ? 1.0 : 0.0;
      }

      // Spatial Doppler calculation for passing traffic audio whoosh
      let minDist = 999;
      let nearestPan = 0;
      const lx = this.camera.position.x;
      const lz = this.camera.position.z;
      _v1.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
      const rLen = Math.hypot(_v1.x, _v1.z) || 1;
      const camRightX = _v1.x / rLen;
      const camRightZ = _v1.z / rLen;
      const traffic = this.city.trafficCars;
      for (let i = 0; i < traffic.length; i++) {
        const tc = traffic[i];
        const dx = tc.x - lx;
        const dz = tc.z - lz;
        const dist = Math.hypot(dx, dz);
        if (dist < minDist) {
          minDist = dist;
          nearestPan = dist > 0.5 ? (dx * camRightX + dz * camRightZ) / dist : 0;
        }
      }
      const trafficProximity = minDist < 42 ? 1 - minDist / 42 : 0;
      const closingRate = (this.prevTrafficMinDist - minDist) / Math.max(0.001, dt);
      this.prevTrafficMinDist = minDist;
      const trafficClosingNorm = minDist < 42 ? THREE.MathUtils.clamp(closingRate / 38, -1, 1) : 0;

      const speedNorm = Math.min(1, this.vehicle.speedKmh / spec.topSpeedKmh);
      this.audio.update(
        this.vehicle.rpmNorm,
        this.input.throttle ? 1 : 0,
        this.vehicle.slipRatio,
        this.vehicle.isBoosting,
        speedNorm,
        this.bigBudgetFx ? this.rainIntensity : 0.05,
        trafficProximity,
        trafficClosingNorm,
        nearestPan,
        this.tourActive || this.inStartMenu,
      );

      this.fpsFrames++;
      this.fpsAccum += rawDelta;
      if (this.fpsAccum >= 0.5) {
        this.currentFps = Math.max(1, Math.round(this.fpsFrames / this.fpsAccum));
        this.fpsFrames = 0;
        this.fpsAccum = 0;
      }

      this.hudAccum += dt;
      if (this.hudAccum >= 0.05) {
        this.hudAccum = 0;
        this.emitTelemetry();
      }

      if (this.isSoftwareGl || !this.composer) {
        this.renderer.render(this.scene, this.camera);
      } else {
        this.composer.render();
      }
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.detachEvents();

    this.audio.dispose();
    this.city.dispose();
    this.skyWeather.dispose();
    this.events.dispose();
    this.textures.dispose();
    this.envTex.dispose();

    for (const rig of this.carRigs.values()) rig.dispose();

    this.rainMesh.geometry.dispose();
    (this.rainMesh.material as THREE.Material).dispose();
    this.skidMesh.geometry.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();

    if (this.composer) this.composer.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

export { CIRCUIT_EVENTS };

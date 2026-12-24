import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Canvas, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls, useGLTF, useProgress } from '@react-three/drei';
import {
  AlertCircle,
  Crosshair,
  Download,
  Maximize2,
  MessageSquarePlus,
  Send,
  X,
} from 'lucide-react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { apiFetch } from '../api';
import { AuthSession } from '../types';

export interface ViewerSupplierOption {
  _id: string;
  name: string;
}

interface PinPosition {
  x: number;
  y: number;
  z: number;
}

interface CommentRecord {
  _id: string;
  rfqId: string;
  supplierId: { _id: string; name: string } | string;
  parentCommentId?: string | null;
  authorId: { _id: string; name: string; role: string } | string;
  authorRole: string;
  body: string;
  position: PinPosition;
  createdAt: string;
}

interface ViewerStats {
  triangles: number;
  loadMs: number;
  fps: number;
}

function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl')),
    );
  } catch {
    return false;
  }
}

class CanvasErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

function WebGLFallback({ modelUrl }: { modelUrl: string }) {
  return (
    <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-slate-100">
      <div className="max-w-sm bg-base-100 border border-base-300 rounded-lg p-5 shadow-sm flex flex-col items-center gap-2.5">
        <AlertCircle className="w-6 h-6 text-warning" />
        <h4 className="font-semibold text-sm">3D Preview Unavailable</h4>
        <p className="text-xs text-base-content/70">
          WebGL or GPU hardware acceleration is disabled in this browser. Quotes, bid
          lists, and existing comment threads remain fully functional.
        </p>
        <a
          href={modelUrl}
          download
          className="btn btn-xs btn-outline gap-1.5 mt-1"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Download 3D Model (.glb)</span>
        </a>
      </div>
    </div>
  );
}

function LoadingOverlay() {
  const { progress } = useProgress();
  return (
    <Html center>
      <div className="bg-base-100/95 border border-base-300 rounded-lg px-4 py-3 shadow-sm text-center min-w-44">
        <p className="text-xs font-medium text-slate-700 mb-1.5">
          Loading 3D model… {Math.round(progress)}%
        </p>
        <progress
          className="progress progress-primary w-36 h-1.5"
          value={progress}
          max={100}
        />
      </div>
    </Html>
  );
}

interface ModelSceneProps {
  modelUrl: string;
  sectionValue: number; // 0 (no cut) to 1 (full cut)
  explodeValue: number; // 0 (assembled) to 1 (exploded)
  pinMode: boolean;
  comments: CommentRecord[];
  activeCommentId: string | null;
  pendingPin: PinPosition | null;
  fitSignal: number;
  onSurfacePick: (localPos: PinPosition) => void;
  onSelectPin: (comment: CommentRecord) => void;
  onStats: (stats: Pick<ViewerStats, 'triangles' | 'loadMs'>) => void;
  onFps: (fps: number) => void;
}

const ModelScene = React.memo(function ModelScene({
  modelUrl,
  sectionValue,
  explodeValue,
  pinMode,
  comments,
  activeCommentId,
  pendingPin,
  fitSignal,
  onSurfacePick,
  onSelectPin,
  onStats,
  onFps,
}: ModelSceneProps) {
  const loadStartRef = useRef<number>(performance.now());
  const gltf = useGLTF(modelUrl);
  const { camera, gl } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const controlsRef = useRef<OrbitControlsImpl>(null);

  // Smooth camera focus state (canceled immediately when user drags)
  const focusGoalRef = useRef<{
    target: THREE.Vector3;
    camPos: THREE.Vector3;
  } | null>(null);

  // Clone scene once so multiple viewer mounts never mutate each other
  const { clonedScene, centerOffset, scaleFactor, boundsY, origPositions, meshDirs, triangles } =
    useMemo(() => {
      const clone = gltf.scene.clone(true);
      const box = new THREE.Box3().setFromObject(clone);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z, 0.001);
      // Normalize every model to fit nicely inside ~4 scene units
      const scale = 4 / maxDim;

      const positions = new Map<THREE.Mesh, THREE.Vector3>();
      const dirs = new Map<THREE.Mesh, THREE.Vector3>();
      let triCount = 0;

      clone.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          // Clone material so clipping planes stay isolated to this viewer
          if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map((m) => m.clone());
          } else if (mesh.material) {
            mesh.material = mesh.material.clone();
          }

          positions.set(mesh, mesh.position.clone());
          const meshBox = new THREE.Box3().setFromObject(mesh);
          const meshCenter = meshBox.getCenter(new THREE.Vector3());
          const dir = meshCenter.clone().sub(center);
          if (dir.lengthSq() < 0.0001) {
            dir.set(0, 1, 0);
          } else {
            dir.normalize();
          }
          dirs.set(mesh, dir);

          const geo = mesh.geometry;
          if (geo.index) {
            triCount += geo.index.count / 3;
          } else if (geo.attributes.position) {
            triCount += geo.attributes.position.count / 3;
          }
        }
      });

      const halfHeight = (size.y * scale) / 2;

      return {
        clonedScene: clone,
        centerOffset: center.clone().multiplyScalar(-scale),
        scaleFactor: scale,
        boundsY: { min: -halfHeight, max: halfHeight },
        origPositions: positions,
        meshDirs: dirs,
        triangles: Math.round(triCount),
      };
    }, [gltf.scene]);

  // Report measured load time + triangle count once
  useEffect(() => {
    const loadMs = Math.round(performance.now() - loadStartRef.current);
    onStats({ triangles, loadMs });
  }, [triangles, onStats]);

  // Apply section cut clipping plane along Y axis
  const clipPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, -1, 0), 100), []);
  useEffect(() => {
    gl.localClippingEnabled = true;
    const enabled = sectionValue > 0.01;
    // Map slider 0 -> top (no cut) and 1 -> bottom
    clipPlane.constant = THREE.MathUtils.lerp(
      boundsY.max + 0.5,
      boundsY.min - 0.1,
      sectionValue,
    );

    clonedScene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          mat.clippingPlanes = enabled ? [clipPlane] : [];
          mat.clipShadows = enabled;
          mat.side = enabled ? THREE.DoubleSide : THREE.FrontSide;
          mat.needsUpdate = true;
        }
      }
    });
  }, [sectionValue, clonedScene, clipPlane, boundsY, gl]);

  // Apply exploded view offset to every child mesh
  useEffect(() => {
    const distance = explodeValue * (1.2 / Math.max(scaleFactor, 0.001));
    origPositions.forEach((origPos, mesh) => {
      const dir = meshDirs.get(mesh);
      if (dir) {
        mesh.position.copy(origPos).addScaledVector(dir, distance);
      }
    });
  }, [explodeValue, origPositions, meshDirs, scaleFactor]);

  // Fit-to-view reset when user clicks Fit button
  useEffect(() => {
    if (fitSignal === 0) return;
    focusGoalRef.current = {
      target: new THREE.Vector3(0, 0, 0),
      camPos: new THREE.Vector3(4.5, 3.2, 4.5),
    };
  }, [fitSignal]);

  // Smoothly focus camera when user selects a comment from the side list
  useEffect(() => {
    if (!activeCommentId) return;
    const found = comments.find((c) => c._id === activeCommentId);
    if (!found || !controlsRef.current) return;

    const target = new THREE.Vector3(found.position.x, found.position.y, found.position.z);
    const currentDir = camera.position
      .clone()
      .sub(controlsRef.current.target)
      .normalize();
    if (currentDir.lengthSq() < 0.001) {
      currentDir.set(1, 0.7, 1).normalize();
    }
    const camPos = target.clone().addScaledVector(currentDir, 2.8);
    focusGoalRef.current = { target, camPos };
  }, [activeCommentId, comments, camera]);

  // Throttled FPS meter (~1 update/second so React stays calm)
  const fpsFramesRef = useRef(0);
  const fpsLastRef = useRef(performance.now());

  useFrame((_state, delta) => {
    // 1. FPS sampling
    fpsFramesRef.current += 1;
    const nowMs = performance.now();
    if (nowMs - fpsLastRef.current >= 1000) {
      const fps = Math.round((fpsFramesRef.current * 1000) / (nowMs - fpsLastRef.current));
      onFps(fps);
      fpsFramesRef.current = 0;
      fpsLastRef.current = nowMs;
    }

    // 2. Smooth camera focus transition
    const goal = focusGoalRef.current;
    const controls = controlsRef.current;
    if (goal && controls) {
      const alpha = Math.min(1, delta * 6);
      controls.target.lerp(goal.target, alpha);
      camera.position.lerp(goal.camPos, alpha);
      controls.update();

      if (
        camera.position.distanceTo(goal.camPos) < 0.02 &&
        controls.target.distanceTo(goal.target) < 0.02
      ) {
        focusGoalRef.current = null;
      }
    }
  });

  function handlePointerClick(e: ThreeEvent<MouseEvent>) {
    if (!pinMode || !groupRef.current) return;
    e.stopPropagation();
    // Convert hit point from world space into the model's local space so pins stay anchored.
    const localPoint = groupRef.current.worldToLocal(e.point.clone());
    onSurfacePick({
      x: Number(localPoint.x.toFixed(4)),
      y: Number(localPoint.y.toFixed(4)),
      z: Number(localPoint.z.toFixed(4)),
    });
  }

  return (
    <>
      <ambientLight intensity={0.7} />
      <directionalLight position={[6, 8, 6]} intensity={1.1} />
      <directionalLight position={[-6, -4, -6]} intensity={0.45} />

      {/* Root group holds BOTH the model and all pins in the exact same coordinate space */}
      <group ref={groupRef}>
        <primitive
          object={clonedScene}
          position={centerOffset}
          scale={scaleFactor}
          onClick={handlePointerClick}
        />

        {comments.map((comment, idx) => {
          const isActive = comment._id === activeCommentId;
          return (
            <Html
              key={comment._id}
              position={[comment.position.x, comment.position.y, comment.position.z]}
              center
              distanceFactor={8}
            >
              <button
                type="button"
                title={comment.body}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPin(comment);
                }}
                className={`w-6 h-6 rounded-full text-[11px] font-bold shadow border-2 flex items-center justify-center transition-transform cursor-pointer ${
                  isActive
                    ? 'bg-primary text-primary-content border-white scale-125'
                    : 'bg-white text-slate-800 border-primary hover:scale-110'
                }`}
              >
                {idx + 1}
              </button>
            </Html>
          );
        })}

        {pendingPin && (
          <Html position={[pendingPin.x, pendingPin.y, pendingPin.z]} center distanceFactor={8}>
            <div className="w-6 h-6 rounded-full bg-warning text-warning-content border-2 border-white shadow flex items-center justify-center text-[11px] font-bold animate-pulse">
              +
            </div>
          </Html>
        )}
      </group>

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping
        dampingFactor={0.08}
        onStart={() => {
          focusGoalRef.current = null;
        }}
      />
    </>
  );
});

interface PartViewer3DProps {
  modelUrl: string;
  partLabel?: string;
  /** Omit session/rfqId for preview-only mode (e.g. on the Parts page). */
  session?: AuthSession;
  rfqId?: string;
  suppliers?: ViewerSupplierOption[];
  compact?: boolean;
}

export function PartViewer3D({
  modelUrl,
  partLabel,
  session,
  rfqId,
  suppliers = [],
  compact = false,
}: PartViewer3DProps) {
  const showComments = Boolean(session && rfqId);
  const role = session?.user.role;
  const isSupplier = role === 'supplier';
  const isBuyer = role === 'buyer';

  // Buyer/manager picks one private supplier thread at a time.
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>(
    suppliers[0]?._id ?? '',
  );
  const [comments, setComments] = useState<CommentRecord[]>([]);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [pinMode, setPinMode] = useState(false);
  const [pendingPin, setPendingPin] = useState<PinPosition | null>(null);
  const [draftBody, setDraftBody] = useState('');
  const [replyText, setReplyText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [commentError, setCommentError] = useState('');

  // Viewer controls
  const [sectionValue, setSectionValue] = useState(0);
  const [explodeValue, setExplodeValue] = useState(0);
  const [fitSignal, setFitSignal] = useState(0);
  const [stats, setStats] = useState<ViewerStats>({ triangles: 0, loadMs: 0, fps: 0 });

  // Keep selectedSupplierId valid when bidList loads/changes
  useEffect(() => {
    if (!isSupplier && suppliers.length > 0 && !selectedSupplierId) {
      setSelectedSupplierId(suppliers[0]._id);
    }
  }, [isSupplier, suppliers, selectedSupplierId]);

  const fetchComments = useCallback(async () => {
    if (!session || !rfqId) return;
    if (!isSupplier && !selectedSupplierId) {
      setComments([]);
      return;
    }

    setCommentError('');
    try {
      const params = !isSupplier
        ? `?supplierId=${encodeURIComponent(selectedSupplierId)}`
        : '';
      const res = await apiFetch(`/api/rfqs/${rfqId}/comments${params}`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setCommentError(data.error || 'Failed to load comments');
        return;
      }
      setComments(data.comments);
    } catch {
      setCommentError('Cannot reach the server');
    }
  }, [session, rfqId, isSupplier, selectedSupplierId]);

  useEffect(() => {
    setActiveCommentId(null);
    setPendingPin(null);
    fetchComments();
  }, [fetchComments]);

  const handleStats = useCallback((next: Pick<ViewerStats, 'triangles' | 'loadMs'>) => {
    setStats((prev) => ({ ...prev, ...next }));
  }, []);

  const handleFps = useCallback((fps: number) => {
    setStats((prev) => ({ ...prev, fps }));
  }, []);

  const handleSurfacePick = useCallback((localPos: PinPosition) => {
    setPendingPin(localPos);
    setActiveCommentId(null);
    setCommentError('');
  }, []);

  const handleSelectPin = useCallback((comment: CommentRecord) => {
    setActiveCommentId(comment._id);
  }, []);

  async function handlePostComment() {
    if (!session || !rfqId || !pendingPin || !draftBody.trim()) return;
    setSubmitting(true);
    setCommentError('');

    try {
      const payload: Record<string, unknown> = {
        body: draftBody.trim(),
        position: pendingPin,
      };
      if (!isSupplier) {
        payload.supplierId = selectedSupplierId;
      }

      const res = await apiFetch(`/api/rfqs/${rfqId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setCommentError(data.error || 'Failed to save comment');
        return;
      }

      setDraftBody('');
      setPendingPin(null);
      setPinMode(false);
      setComments((prev) => [...prev, data.comment]);
      setActiveCommentId(data.comment._id);
    } catch {
      setCommentError('Cannot reach the server');
    } finally {
      setSubmitting(false);
    }
  }

  // Only top-level pinned comments get numbered markers on the 3D model.
  const pinComments = useMemo(
    () => comments.filter((c) => !c.parentCommentId),
    [comments],
  );

  // Replies grouped under their parent pin ID.
  const repliesByParent = useMemo(() => {
    const map = new Map<string, CommentRecord[]>();
    for (const comment of comments) {
      if (comment.parentCommentId) {
        const list = map.get(comment.parentCommentId) ?? [];
        list.push(comment);
        map.set(comment.parentCommentId, list);
      }
    }
    return map;
  }, [comments]);

  const activePinIndex = pinComments.findIndex((c) => c._id === activeCommentId);
  const activePin = activePinIndex >= 0 ? pinComments[activePinIndex] : null;

  async function handlePostReply() {
    if (!session || !rfqId || !replyText.trim()) return;
    // Default to the selected pin; if none selected yet, reply to the latest pin.
    const targetPin = activePin ?? pinComments[pinComments.length - 1];
    if (!targetPin) {
      setCommentError('Pin a point on the model first to start a thread.');
      return;
    }

    setSubmitting(true);
    setCommentError('');
    try {
      const payload: Record<string, unknown> = {
        body: replyText.trim(),
        parentCommentId: targetPin._id,
      };
      if (!isSupplier) {
        payload.supplierId = selectedSupplierId;
      }

      const res = await apiFetch(`/api/rfqs/${rfqId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setCommentError(data.error || 'Failed to send reply');
        return;
      }

      setReplyText('');
      setComments((prev) => [...prev, data.comment]);
      setActiveCommentId(targetPin._id);
    } catch {
      setCommentError('Cannot reach the server');
    } finally {
      setSubmitting(false);
    }
  }

  const canPin = showComments && (isSupplier || (isBuyer && Boolean(selectedSupplierId)));
  const viewerHeight = compact ? 'h-80' : 'h-[460px]';
  const webglSupported = useMemo(() => isWebGLAvailable(), []);

  return (
    <div className="card bg-base-100 border border-base-300 shadow-sm overflow-hidden">
      {/* Header / controls toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-base-200 bg-base-100">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="font-semibold text-sm truncate">
            {partLabel ? `3D View — ${partLabel}` : '3D Part Viewer'}
          </h3>
        </div>

        {webglSupported && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="text-base-content/60">Section</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={sectionValue}
                onChange={(e) => setSectionValue(Number(e.target.value))}
                className="range range-xs range-primary w-20"
              />
            </label>

            <label className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="text-base-content/60">Explode</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={explodeValue}
                onChange={(e) => setExplodeValue(Number(e.target.value))}
                className="range range-xs range-primary w-20"
              />
            </label>

            <button
              type="button"
              className="btn btn-xs btn-outline gap-1"
              onClick={() => setFitSignal((s) => s + 1)}
            >
              <Maximize2 className="w-3 h-3" />
              <span>Fit</span>
            </button>

            {canPin && (
              <button
                type="button"
                className={`btn btn-xs gap-1 ${pinMode ? 'btn-warning' : 'btn-primary btn-outline'}`}
                onClick={() => {
                  setPinMode((m) => !m);
                  setPendingPin(null);
                }}
              >
                <Crosshair className="w-3 h-3" />
                <span>{pinMode ? 'Click model…' : 'Pin Comment'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main viewer + optional comment side panel */}
      <div className={`grid grid-cols-1 ${showComments ? 'lg:grid-cols-3' : ''}`}>
        {/* 3D Canvas */}
        <div
          className={`relative ${viewerHeight} bg-gradient-to-b from-slate-100 to-slate-200 ${
            showComments ? 'lg:col-span-2' : ''
          } ${pinMode ? 'cursor-crosshair' : ''}`}
        >
          {webglSupported ? (
            <CanvasErrorBoundary fallback={<WebGLFallback modelUrl={modelUrl} />}>
              <Canvas
                camera={{ position: [4.5, 3.2, 4.5], fov: 45 }}
                gl={{ localClippingEnabled: true, antialias: true }}
                dpr={[1, 2]}
              >
                <Suspense fallback={<LoadingOverlay />}>
                  <ModelScene
                    modelUrl={modelUrl}
                    sectionValue={sectionValue}
                    explodeValue={explodeValue}
                    pinMode={pinMode}
                    comments={pinComments}
                    activeCommentId={activeCommentId}
                    pendingPin={pendingPin}
                    fitSignal={fitSignal}
                    onSurfacePick={handleSurfacePick}
                    onSelectPin={handleSelectPin}
                    onStats={handleStats}
                    onFps={handleFps}
                  />
                </Suspense>
              </Canvas>

              {/* Subtle measured stats overlay (triangles, load time, FPS) */}
              <div className="absolute bottom-2 left-2 bg-base-100/85 border border-base-300 rounded px-2 py-1 text-[11px] font-mono text-slate-600 flex items-center gap-3 pointer-events-none">
                <span>{stats.triangles.toLocaleString()} tris</span>
                <span>{stats.loadMs} ms load</span>
                <span>{stats.fps} fps</span>
              </div>

              {pinMode && (
                <div className="absolute top-2 left-2 bg-warning/90 text-warning-content rounded px-2.5 py-1 text-xs font-medium pointer-events-none">
                  Click anywhere on the part surface to drop a pin
                </div>
              )}
            </CanvasErrorBoundary>
          ) : (
            <WebGLFallback modelUrl={modelUrl} />
          )}
        </div>

        {/* Side comments panel (strictly isolated per supplier thread) */}
        {showComments && (
          <div className="border-t lg:border-t-0 lg:border-l border-base-200 flex flex-col max-h-[460px] bg-base-100">
            <div className="p-3 border-b border-base-200 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-xs uppercase tracking-wider text-slate-600">
                  {isSupplier ? 'Private Thread (Buyer & You)' : 'Supplier Threads'}
                </span>
                <span className="badge badge-xs badge-ghost">{comments.length}</span>
              </div>

              {!isSupplier && (
                suppliers.length > 0 ? (
                  <select
                    className="select select-bordered select-xs w-full"
                    value={selectedSupplierId}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                  >
                    {suppliers.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="text-xs text-base-content/60">
                    Invite suppliers to enable comment threads.
                  </p>
                )
              )}
            </div>

            {commentError && (
              <div className="mx-3 mt-2 text-xs text-error bg-error/10 rounded px-2 py-1">
                {commentError}
              </div>
            )}

            {/* Pending pin composer */}
            {pendingPin && (
              <div className="p-3 border-b border-amber-200 bg-amber-50/70 flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-amber-900 flex items-center gap-1">
                    <MessageSquarePlus className="w-3.5 h-3.5" />
                    New pin ({pendingPin.x.toFixed(2)}, {pendingPin.y.toFixed(2)},{' '}
                    {pendingPin.z.toFixed(2)})
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs btn-square"
                    onClick={() => setPendingPin(null)}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
                <textarea
                  className="textarea textarea-bordered textarea-xs w-full bg-base-100"
                  rows={2}
                  placeholder="Describe the issue or question on this spot..."
                  value={draftBody}
                  onChange={(e) => setDraftBody(e.target.value)}
                  autoFocus
                />
                <button
                  type="button"
                  className="btn btn-xs btn-primary gap-1 self-end"
                  disabled={submitting || !draftBody.trim()}
                  onClick={handlePostComment}
                >
                  <Send className="w-3 h-3" />
                  <span>{submitting ? 'Saving...' : 'Post Pin'}</span>
                </button>
              </div>
            )}

            {/* Comment list with nested replies */}
            <div className="flex-1 overflow-y-auto divide-y divide-base-200">
              {pinComments.length === 0 ? (
                <p className="text-xs text-base-content/60 text-center py-8 px-4">
                  {canPin
                    ? 'No pinned comments yet. Click "Pin Comment" and click on the 3D model.'
                    : 'No comments in this thread yet.'}
                </p>
              ) : (
                pinComments.map((comment, idx) => {
                  const isActive = comment._id === activeCommentId;
                  const authorName =
                    typeof comment.authorId === 'object' && comment.authorId
                      ? comment.authorId.name
                      : 'User';
                  const replies = repliesByParent.get(comment._id) ?? [];

                  return (
                    <div
                      key={comment._id}
                      className={`transition-colors ${
                        isActive ? 'bg-primary/5 border-l-2 border-primary' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveCommentId(comment._id)}
                        className="w-full text-left px-3 py-2.5 hover:bg-slate-50"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="w-5 h-5 rounded-full bg-primary text-primary-content text-[10px] font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <span className="text-xs font-medium truncate">{authorName}</span>
                          <span className="badge badge-xs badge-ghost capitalize shrink-0">
                            {comment.authorRole}
                          </span>
                        </div>
                        <p className="text-xs text-base-content/80 mt-1 pl-6">{comment.body}</p>
                        <p className="text-[10px] text-base-content/50 mt-1 pl-6">
                          {new Date(comment.createdAt).toLocaleString()}
                        </p>
                      </button>

                      {replies.length > 0 && (
                        <div className="pl-7 pr-3 pb-2.5 flex flex-col gap-1.5">
                          {replies.map((reply) => {
                            const replyAuthor =
                              typeof reply.authorId === 'object' && reply.authorId
                                ? reply.authorId.name
                                : 'User';
                            return (
                              <div
                                key={reply._id}
                                className="rounded bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-xs"
                              >
                                <div className="flex items-center gap-1.5">
                                  <span className="font-medium truncate">{replyAuthor}</span>
                                  <span className="badge badge-xs badge-ghost capitalize">
                                    {reply.authorRole}
                                  </span>
                                </div>
                                <p className="text-base-content/80 mt-0.5">{reply.body}</p>
                                <p className="text-[10px] text-base-content/50 mt-0.5">
                                  {new Date(reply.createdAt).toLocaleString()}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Common reply bar (both buyer and supplier can reply to a selected pin) */}
            {canPin && pinComments.length > 0 && (
              <div className="p-2.5 border-t border-base-200 bg-slate-50/70 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] text-base-content/60">
                  <span>
                    {activePin
                      ? `Replying to pin #${activePinIndex + 1}`
                      : `Replying to pin #${pinComments.length} (click any pin to switch)`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    className="input input-bordered input-xs flex-1 bg-base-100"
                    placeholder="Write a reply..."
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handlePostReply();
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-xs btn-primary btn-square"
                    disabled={submitting || !replyText.trim()}
                    onClick={handlePostReply}
                    title="Send reply"
                  >
                    <Send className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

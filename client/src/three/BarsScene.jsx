import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { CanvasTexture, MathUtils, SRGBColorSpace } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import Stage, { reducedMotion } from "./Stage.jsx";

const HEIGHT = 2.6;
const STEP = 0.72;

function Label({ text, position }) {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    ctx.font = "500 34px -apple-system, 'Segoe UI', sans-serif";
    ctx.fillStyle = "#a1a1a6";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 64, 32);
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    return t;
  }, [text]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <sprite position={position} scale={[0.64, 0.32, 1]}>
      <spriteMaterial map={texture} transparent />
    </sprite>
  );
}

function Column({ x, value, max, color, active }) {
  const mesh = useRef();
  const height = Math.max(0.03, (value / max) * HEIGHT);
  const geometry = useMemo(() => new RoundedBoxGeometry(0.26, 1, 0.36, 3, 0.05), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame((_, dt) => {
    const next = reducedMotion() ? height : MathUtils.damp(mesh.current.scale.y, height, 4, dt);
    mesh.current.scale.y = next;
    mesh.current.position.y = next / 2;
  });
  return (
    <mesh ref={mesh} position={[x, 0, 0]} scale={[1, 0.03, 1]} geometry={geometry}>
      <meshPhysicalMaterial color={color} metalness={0.35} roughness={0.22} clearcoat={1}
        emissive={color} emissiveIntensity={active ? 0.65 : 0.12} />
    </mesh>
  );
}

function Chart({ monthly, turn, active, onHover }) {
  const group = useRef();
  const { viewport } = useThree();
  const max = Math.max(1, ...monthly.map((m) => m.opened));
  const width = monthly.length * STEP;
  useFrame((_, dt) => {
    group.current.rotation.y = MathUtils.damp(group.current.rotation.y, turn.current, 6, dt);
  });
  return (
    <group ref={group} position={[0, -1.2, 0]} scale={Math.min(1, viewport.width / (width + 0.6))}>
      {monthly.map((m, i) => (
        <group key={m.month} position={[i * STEP - width / 2 + STEP / 2, 0, 0]}>
          <Column x={-0.14} value={m.opened} max={max} color="#0a84ff" active={active === m} />
          <Column x={0.14} value={m.merged} max={max} color="#bf5af2" active={active === m} />
          <Label text={m.label} position={[0, -0.25, 0.35]} />
          {/* invisible, full-height hover target so short months are easy to point at */}
          <mesh position={[0, HEIGHT / 2, 0]} onPointerOver={() => onHover(m)} onPointerOut={() => onHover(null)}>
            <boxGeometry args={[STEP, HEIGHT, 0.4]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, -0.03, 0]}>
        <boxGeometry args={[width + 0.2, 0.04, 0.9]} />
        <meshStandardMaterial color="#2c2c2e" metalness={0.6} roughness={0.35} />
      </mesh>
    </group>
  );
}

export default function BarsScene({ monthly }) {
  const [active, setActive] = useState(null);
  const turn = useRef(-0.1);
  const drag = (e) => {
    if (e.buttons !== 1) return;
    turn.current = MathUtils.clamp(turn.current + e.movementX * 0.006, -0.8, 0.8);
  };
  return (
    <>
      <Stage className="barsCanvas" camera={{ position: [0, 1.1, 8], fov: 34 }} onPointerMove={drag} aria-hidden="true">
        <Chart monthly={monthly} turn={turn} active={active} onHover={setActive} />
      </Stage>
      <div className="legend small muted">
        <span className="dot opened" /> opened <span className="dot merged" /> merged
        <span className="barsHint">{active ? `${active.month}: ${active.opened} opened, ${active.merged} merged` : "drag to rotate · hover a month"}</span>
      </div>
    </>
  );
}

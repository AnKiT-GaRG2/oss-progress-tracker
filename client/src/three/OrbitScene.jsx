import { useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { MathUtils } from "three";
import Stage, { reducedMotion } from "./Stage.jsx";

const COLORS = ["#0a84ff", "#bf5af2", "#30d158", "#ff9f0a", "#ff375f", "#64d2ff", "#ffd60a", "#5e5ce6"];
const IDLE = COLORS.slice(0, 6).map((_, i) => ({ org: null, merged: (i % 3) * 3 }));

function Core({ speed }) {
  const ball = useRef();
  const shell = useRef();
  useFrame((_, dt) => {
    ball.current.rotation.y += dt * 0.25 * speed;
    shell.current.rotation.y -= dt * 0.12 * speed;
    shell.current.rotation.x += dt * 0.07 * speed;
  });
  return (
    <group>
      <mesh ref={ball}>
        <icosahedronGeometry args={[1, 12]} />
        <meshPhysicalMaterial color="#1c3f7c" metalness={0.65} roughness={0.12} clearcoat={1} iridescence={1} iridescenceIOR={1.6} />
      </mesh>
      <mesh ref={shell}>
        <icosahedronGeometry args={[1.22, 2]} />
        <meshBasicMaterial color="#64d2ff" wireframe transparent opacity={0.14} />
      </mesh>
    </group>
  );
}

// Ring around the core that fills up with the readiness score.
function ScoreRing({ score }) {
  const arc = (Math.max(0, Math.min(100, score)) / 100) * Math.PI * 2;
  return (
    <group rotation={[0.25, -0.2, 0]}>
      <mesh>
        <torusGeometry args={[1.55, 0.025, 12, 128]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.1} />
      </mesh>
      {arc > 0 && (
        <mesh rotation={[0, 0, Math.PI / 2]} scale={[-1, 1, 1]}>
          <torusGeometry key={arc} args={[1.55, 0.06, 16, 128, arc]} />
          <meshStandardMaterial color="#30d158" emissive="#30d158" emissiveIntensity={0.7} />
        </mesh>
      )}
    </group>
  );
}

function Planet({ item, index, speed, onHover }) {
  const planet = useRef();
  const [hovered, setHovered] = useState(false);
  const radius = 2.15 + index * 0.33;
  const size = 0.11 + Math.min(item.merged, 20) * 0.011;
  const angle = useRef(index * 2.4);
  useFrame((_, dt) => {
    angle.current += dt * (0.32 - index * 0.025) * speed * (hovered ? 0.1 : 1);
    planet.current.position.set(Math.cos(angle.current) * radius, 0, Math.sin(angle.current) * radius);
    planet.current.scale.setScalar(MathUtils.damp(planet.current.scale.x, hovered ? 1.45 : 1, 8, dt));
  });
  const over = (on) => (e) => {
    if (!item.org) return;
    e.stopPropagation();
    setHovered(on);
    onHover(on ? item : null);
    document.body.style.cursor = on ? "pointer" : "";
  };
  return (
    <group rotation={[((index % 3) - 1) * 0.12, 0, ((index % 2) - 0.5) * 0.16]}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[radius, 0.004, 6, 160]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.12} />
      </mesh>
      <mesh ref={planet} onPointerOver={over(true)} onPointerOut={over(false)}
        onClick={() => item.org && window.open(`https://github.com/${item.org}`, "_blank", "noopener")}>
        <sphereGeometry args={[size, 32, 32]} />
        <meshPhysicalMaterial color={COLORS[index % COLORS.length]} metalness={0.3} roughness={0.2} clearcoat={1}
          emissive={COLORS[index % COLORS.length]} emissiveIntensity={hovered ? 0.6 : 0.18} />
      </mesh>
    </group>
  );
}

function Dust({ speed }) {
  const points = useRef();
  const positions = useMemo(() => {
    const out = new Float32Array(600 * 3);
    for (let i = 0; i < out.length; i += 3) {
      out[i] = (Math.random() - 0.5) * 22;
      out[i + 1] = (Math.random() - 0.5) * 12;
      out[i + 2] = (Math.random() - 0.5) * 12 - 3;
    }
    return out;
  }, []);
  useFrame((_, dt) => { points.current.rotation.y += dt * 0.012 * speed; });
  return (
    <points ref={points}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={positions.length / 3} array={positions} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial size={0.025} color="#a1a1a6" transparent opacity={0.6} />
    </points>
  );
}

function System({ orgs, score, busy, onHover }) {
  const group = useRef();
  const { viewport } = useThree();
  const still = reducedMotion();
  const speed = still ? 0 : busy ? 5 : 1;
  const items = orgs.length ? orgs.slice(0, 8) : IDLE;
  // Shrink to fit narrow screens.
  const outer = 2.15 + (items.length - 1) * 0.33;
  const scale = Math.min(1, viewport.width / (outer * 2.15), viewport.height / (outer * 1.7));
  useFrame(({ pointer }, dt) => {
    if (still) return;
    group.current.rotation.x = MathUtils.damp(group.current.rotation.x, 0.42 - pointer.y * 0.18, 3, dt);
    group.current.rotation.y = MathUtils.damp(group.current.rotation.y, pointer.x * 0.35, 3, dt);
  });
  return (
    <>
      <group ref={group} scale={scale} rotation={[0.42, 0, 0]}>
        <Core speed={speed} />
        <ScoreRing score={score ?? 0} />
        {items.map((item, i) => <Planet key={item.org || i} item={item} index={i} speed={speed} onHover={onHover} />)}
      </group>
      <Dust speed={speed} />
    </>
  );
}

export default function OrbitScene({ orgs, score, busy }) {
  const [hovered, setHovered] = useState(null);
  return (
    <div className="orbit">
      <Stage className="orbitCanvas" camera={{ position: [0, 0, 8.4], fov: 40 }} aria-hidden="true">
        <System orgs={orgs} score={score} busy={busy} onHover={setHovered} />
      </Stage>
      <div className="orbitCaption" aria-live="polite">
        {hovered ? <><b>{hovered.org}</b> · {hovered.merged} merged · {hovered.open} open</>
          : orgs.length ? <>Your orbit{score != null && <> · readiness <b>{Math.round(score)}</b>/100</>} · hover a planet</>
            : "Your open-source orbit starts here"}
      </div>
    </div>
  );
}

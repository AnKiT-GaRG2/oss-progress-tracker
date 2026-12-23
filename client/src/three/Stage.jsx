import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { PMREMGenerator } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Soft studio reflections, generated locally (no image download).
function Studio() {
  const { gl, scene } = useThree();
  const env = useMemo(() => {
    const pmrem = new PMREMGenerator(gl);
    const texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    return texture;
  }, [gl]);
  useEffect(() => {
    scene.environment = env;
    return () => { scene.environment = null; env.dispose(); };
  }, [scene, env]);
  return null;
}

// A canvas that stops rendering while it is scrolled out of view.
export default function Stage({ children, camera, className, ...rest }) {
  const box = useRef(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    seen.observe(box.current);
    return () => seen.disconnect();
  }, []);
  return (
    <div ref={box} className={className} {...rest}>
      <Canvas camera={camera} dpr={[1, 1.75]} gl={{ antialias: true, alpha: true }} frameloop={visible ? "always" : "never"}>
        <Studio />
        <ambientLight intensity={0.35} />
        <directionalLight position={[4, 6, 5]} intensity={1.6} />
        <pointLight position={[-5, -2, 3]} intensity={30} color="#0a84ff" />
        <pointLight position={[5, -3, -2]} intensity={30} color="#bf5af2" />
        {children}
      </Canvas>
    </div>
  );
}

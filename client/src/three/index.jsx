import { Component, lazy, Suspense } from "react";

// three.js is large, so the 3D code loads after the page is already usable.
const Orbit = lazy(() => import("./OrbitScene.jsx"));
const Bars = lazy(() => import("./BarsScene.jsx"));

const hasWebGL = (() => {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2"));
  } catch {
    return false;
  }
})();

// If 3D is unavailable or fails, the page keeps working with the fallback.
class Safe extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    const { fallback = null, placeholder, children } = this.props;
    if (!hasWebGL || this.state.failed) return fallback;
    return <Suspense fallback={placeholder ?? fallback}>{children}</Suspense>;
  }
}

export const Orbit3D = (props) => (
  <Safe placeholder={<div className="orbit orbitPlaceholder" />}>
    <Orbit {...props} />
  </Safe>
);

export const Bars3D = ({ monthly, fallback }) => (
  <Safe fallback={fallback}>
    <Bars monthly={monthly} />
  </Safe>
);

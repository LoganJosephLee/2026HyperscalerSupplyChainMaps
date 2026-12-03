// Entry point for site/vendor/three-bundle.js, the vendored three.js build the
// 3D map uses. Only the pieces the map needs are imported, so the bundle stays
// small. Rebuild (three and esbuild from npm) with:
//   npx esbuild site/vendor/three-bundle.entry.js --bundle --minify --format=iife \
//     --legal-comments=inline --outfile=site/vendor/three-bundle.js
import {
  AmbientLight,
  BufferGeometry,
  CanvasTexture,
  Color,
  CubicBezierCurve3,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  InstancedMesh,
  Line,
  LineBasicMaterial,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Quaternion,
  RingGeometry,
  Scene,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  Spherical,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";

window.THREE = {
  AmbientLight, BufferGeometry, CanvasTexture, Color, CubicBezierCurve3, DirectionalLight, DoubleSide,
  Float32BufferAttribute, Group, HemisphereLight, InstancedMesh, Line, LineBasicMaterial, MathUtils, Matrix4,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PerspectiveCamera, PlaneGeometry, Points,
  PointsMaterial, Quaternion, RingGeometry, Scene, Shape, ShapeGeometry, SphereGeometry, Spherical, SRGBColorSpace,
  Vector2, Vector3, WebGLRenderer,
  OrbitControls, Line2, LineGeometry, LineMaterial,
};

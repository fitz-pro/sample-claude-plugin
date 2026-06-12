/* Hero backdrop — a slow, flowing noise field rendered on a fullscreen
   quad. Falls back to the plain CSS background when WebGL is missing
   or the user prefers reduced motion. */
(function () {
  "use strict";

  var canvas = document.getElementById("glCanvas");
  if (!canvas || typeof THREE === "undefined") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    canvas.remove();
    return;
  }

  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false, alpha: false, powerPreference: "low-power" });
  } catch (e) {
    canvas.remove();
    return;
  }

  var DPR = Math.min(window.devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(DPR);

  var scene = new THREE.Scene();
  var camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  var uniforms = {
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uMouse: { value: new THREE.Vector2(0.5, 0.5) }
  };

  var material = new THREE.ShaderMaterial({
    uniforms: uniforms,
    vertexShader: [
      "void main() {",
      "  gl_Position = vec4(position, 1.0);",
      "}"
    ].join("\n"),
    fragmentShader: [
      "precision highp float;",
      "uniform float uTime;",
      "uniform vec2 uRes;",
      "uniform vec2 uMouse;",
      "",
      "vec3 hash3(vec2 p){",
      "  vec3 q = vec3(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)), dot(p, vec2(419.2, 371.9)));",
      "  return fract(sin(q) * 43758.5453);",
      "}",
      "float noise(vec2 p){",
      "  vec2 i = floor(p); vec2 f = fract(p);",
      "  vec2 u = f * f * (3.0 - 2.0 * f);",
      "  float a = hash3(i + vec2(0.0,0.0)).x;",
      "  float b = hash3(i + vec2(1.0,0.0)).x;",
      "  float c = hash3(i + vec2(0.0,1.0)).x;",
      "  float d = hash3(i + vec2(1.0,1.0)).x;",
      "  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);",
      "}",
      "float fbm(vec2 p){",
      "  float v = 0.0; float amp = 0.55;",
      "  for (int i = 0; i < 5; i++){",
      "    v += amp * noise(p);",
      "    p = p * 2.04 + vec2(13.7, 7.1);",
      "    amp *= 0.5;",
      "  }",
      "  return v;",
      "}",
      "",
      "void main(){",
      "  vec2 uv = gl_FragCoord.xy / uRes;",
      "  vec2 p = uv;",
      "  p.x *= uRes.x / uRes.y;",
      "",
      "  vec2 drift = (uMouse - 0.5) * 0.25;",
      "  float t = uTime * 0.045;",
      "",
      "  // two layers of warped fbm",
      "  vec2 q = vec2(fbm(p * 1.4 + t), fbm(p * 1.4 - t * 0.7 + 4.2));",
      "  float n = fbm(p * 1.6 + q * 1.1 + drift + vec2(t * 0.6, -t * 0.4));",
      "",
      "  vec3 base   = vec3(0.039, 0.039, 0.043);", // #0a0a0b
      "  vec3 indigo = vec3(0.105, 0.078, 0.220);",
      "  vec3 violet = vec3(0.360, 0.270, 0.760);",
      "  vec3 ember  = vec3(1.000, 0.420, 0.240);",
      "",
      "  vec3 col = base;",
      "  col = mix(col, indigo, smoothstep(0.35, 0.75, n));",
      "  col = mix(col, violet, smoothstep(0.62, 0.95, n) * 0.55);",
      "  float spark = smoothstep(0.78, 1.0, fbm(p * 2.2 - q + vec2(-t, t * 0.8)));",
      "  col = mix(col, ember, spark * 0.5);",
      "",
      "  // vignette so type stays readable",
      "  float vig = smoothstep(1.25, 0.35, distance(uv, vec2(0.5, 0.45)));",
      "  col *= mix(0.55, 1.0, vig);",
      "",
      "  gl_FragColor = vec4(col, 1.0);",
      "}"
    ].join("\n")
  });

  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));

  function resize() {
    var w = canvas.clientWidth || canvas.parentElement.clientWidth;
    var h = canvas.clientHeight || canvas.parentElement.clientHeight;
    renderer.setSize(w, h, false);
    uniforms.uRes.value.set(w * DPR, h * DPR);
  }
  resize();
  window.addEventListener("resize", resize);

  var targetMouse = { x: 0.5, y: 0.5 };
  window.addEventListener("pointermove", function (e) {
    targetMouse.x = e.clientX / window.innerWidth;
    targetMouse.y = 1 - e.clientY / window.innerHeight;
  }, { passive: true });

  var running = true;
  document.addEventListener("visibilitychange", function () {
    running = !document.hidden;
    if (running) requestAnimationFrame(tick);
  });

  // stop rendering when the hero is scrolled away
  var heroVisible = true;
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      heroVisible = entries[0].isIntersecting;
    }).observe(canvas.parentElement);
  }

  var start = performance.now();
  function tick(now) {
    if (!running) return;
    requestAnimationFrame(tick);
    if (!heroVisible) return;
    uniforms.uTime.value = (now - start) / 1000;
    uniforms.uMouse.value.x += (targetMouse.x - uniforms.uMouse.value.x) * 0.04;
    uniforms.uMouse.value.y += (targetMouse.y - uniforms.uMouse.value.y) * 0.04;
    renderer.render(scene, camera);
  }
  requestAnimationFrame(tick);
})();

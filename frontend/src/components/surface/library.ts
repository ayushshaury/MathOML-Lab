/** Ready-made surfaces for the 3D Surface Plotter. */
export interface SurfacePreset {
  id: string;
  name: string;
  category: "physics" | "optimization" | "geometry" | "waves" | "topology";
  expr: string;
  badge: string;
  description: string;
  mathInsight: string;
}

export const SURFACES: SurfacePreset[] = [
  // Classic & Physical Surfaces
  {
    id: "sombrero",
    name: "Sombrero Potential",
    category: "physics",
    expr: "(1 - (x^2 + y^2)/4) * exp(-(x^2 + y^2)/4)",
    badge: "Radial Symmetry",
    description: "Radially symmetric surface with a central peak surrounded by a circular trough.",
    mathInsight: "Features a local maximum at the origin and a continuous ring of minima around it."
  },
  {
    id: "quantum-wavepacket",
    name: "Four-Lobe Harmonic Surface",
    category: "physics",
    expr: "4 * x^2 * y^2 * exp(-(x^2 + y^2))",
    badge: "Multivariable",
    description: "Symmetric 2D surface 4x²y² exp(-(x² + y²)) with four balanced peak lobes across quadrants.",
    mathInsight: "Zero nodal lines run directly along x = 0 and y = 0, dividing four symmetric maxima."
  },
  {
    id: "bessel-shockwave",
    name: "Damped Radial Wave",
    category: "physics",
    expr: "cos(2.5*sqrt(x^2 + y^2)) * exp(-0.25*sqrt(x^2 + y^2))",
    badge: "Wave Decay",
    description: "Concentric radial oscillations decaying smoothly outward with exponential damping.",
    mathInsight: "Combines circular frequency modulation with exponential radial attenuation."
  },
  {
    id: "double-well",
    name: "Double-Well Potential",
    category: "physics",
    expr: "(x^2 - 4)^2 / 8 + y^2 / 2",
    badge: "Bistable Surface",
    description: "Bistable potential surface containing two symmetric minima separated by a central ridge.",
    mathInsight: "Two global minima at x = ±2 are separated by a local ridge at x = 0."
  },
  {
    id: "chladni-plate",
    name: "Chladni Standing Wave",
    category: "physics",
    expr: "cos(2*x)*cos(3*y) - cos(3*x)*cos(2*y)",
    badge: "Standing Waves",
    description: "Vibrational standing wave pattern on a square domain showing symmetric nodal curves.",
    mathInsight: "Zero-elevation nodal contours mark curves where opposing cosine modes cancel."
  },

  // Optimization Benchmarks
  {
    id: "rosenbrock",
    name: "Rosenbrock's 'Banana' Valley",
    category: "optimization",
    expr: "log(1 + (1 - x)^2 + 10*(y - x^2)^2) / 3",
    badge: "Optimization",
    description: "Classic non-convex benchmark for gradient descent, Adam, and second-order optimizers.",
    mathInsight: "Locating the curved parabolic valley is fast, while converging along its floor to (1, 1) is slow."
  },
  {
    id: "ackley",
    name: "Ackley Benchmark",
    category: "optimization",
    expr: "-10*exp(-0.2*sqrt(0.5*(x^2 + y^2))) - 0.5*(cos(2*pi*x) + cos(2*pi*y)) + 10",
    badge: "Global Optimization",
    description: "Multimodal test surface containing many local minima surrounding a central global minimum.",
    mathInsight: "Standard benchmark used to evaluate global search and gradient-free optimizers."
  },
  {
    id: "himmelblau",
    name: "Himmelblau's 4-Minima Terrain",
    category: "optimization",
    expr: "log(1 + (x^2 + y - 11)^2 + (x + y^2 - 7)^2) / 2",
    badge: "Multivariate Calculus",
    description: "Multi-basin multimodal surface with four identical global minima where f(x,y) = 0.",
    mathInsight: "Minima located at (3, 2), (-2.805, 3.131), (-3.779, -3.283), and (3.584, -1.848)."
  },
  {
    id: "rastrigin",
    name: "Rastrigin's Frequency Lattice",
    category: "optimization",
    expr: "(x^2 - 10*cos(2*pi*x)) + (y^2 - 10*cos(2*pi*y)) + 20",
    badge: "Metaheuristics",
    description: "Highly multimodal surface created by superimposing cosine waves on a paraboloid.",
    mathInsight: "Features regularly spaced sinusoidal traps with global minimum at (0, 0)."
  },
  {
    id: "beale",
    name: "Beale's Function Valley",
    category: "optimization",
    expr: "log(1 + (1.5 - x + x*y)^2 + (2.25 - x + x*y^2)^2 + (2.625 - x + x*y^3)^2) / 4",
    badge: "Convex Analysis",
    description: "Unconstrained optimization problem with sharp corners and flat outer regions.",
    mathInsight: "Global minimum located at (3, 0.5) where the objective evaluates to 0."
  },

  // Differential Geometry & Minimal Surfaces
  {
    id: "scherk",
    name: "Scherk's Minimal Surface",
    category: "geometry",
    expr: "log(cos(x) / cos(y))",
    badge: "Differential Geometry",
    description: "Historic zero-mean-curvature minimal surface discovered by Heinrich Scherk in 1834.",
    mathInsight: "Satisfies the minimal surface equation (1+z_y^2)z_xx - 2z_x z_y z_xy + (1+z_x^2)z_yy = 0."
  },
  {
    id: "monkey-saddle",
    name: "Monkey Saddle",
    category: "geometry",
    expr: "x^3 - 3*x*y^2",
    badge: "Singularity Theory",
    description: "Degenerate critical point with zero Gaussian curvature at the origin and three descending valleys.",
    mathInsight: "Named by mathematicians because a saddle for a monkey requires three depressions: two for legs, one for the tail."
  },
  {
    id: "hyperbolic-paraboloid",
    name: "Hyperbolic Paraboloid",
    category: "geometry",
    expr: "x^2 - y^2",
    badge: "Ruled Surfaces",
    description: "Classic doubly-ruled saddle quadric having negative Gaussian curvature everywhere.",
    mathInsight: "Can be constructed entirely from straight lines even though its surface is curved."
  },
  {
    id: "enneper",
    name: "Enneper's Surface Projection",
    category: "geometry",
    expr: "x - (x^3)/3 + x*y^2",
    badge: "Minimal Surface",
    description: "Explicit geometric projection of Enneper's self-intersecting minimal immersion with rotational symmetry.",
    mathInsight: "Exhibits rotational symmetry and negative Gaussian curvature."
  },

  // Periodic & Spiral Waves
  {
    id: "vortex-spiral",
    name: "Logarithmic Spiral Wave",
    category: "waves",
    expr: "sin(3*atan2(y, x) + sqrt(x^2 + y^2))",
    badge: "Fluid Mechanics",
    description: "Spiral waveform combining radial distance with azimuthal angle atan2(y, x).",
    mathInsight: "Angular phase shifts proportional to radial distance produce multi-arm spiral contours."
  },
  {
    id: "ripple-wave",
    name: "Sinc Radial Wave",
    category: "waves",
    expr: "sin(sqrt(x^2 + y^2)) / (sqrt(x^2 + y^2) + 0.1)",
    badge: "Wave Propagation",
    description: "Circular wave radiating outward from the origin with 1/r radial attenuation.",
    mathInsight: "2D radial counterpart of the cardinal sine function sin(r)/r."
  },
  {
    id: "egg-crate",
    name: "Periodic Checkerboard Lattice",
    category: "waves",
    expr: "sin(x)*cos(y)",
    badge: "Periodic Lattice",
    description: "Regular 2D lattice of alternating sinusoidal peaks, saddles, and troughs.",
    mathInsight: "Forms an infinite doubly-periodic surface with saddle points where sin(x) and cos(y) vanish."
  },
  {
    id: "cross-wave",
    name: "Three-Wave Superposition",
    category: "waves",
    expr: "sin(x) + sin(y) + sin(x + y)",
    badge: "Superposition",
    description: "Sum of three non-collinear plane waves producing hexagonal periodicity.",
    mathInsight: "Demonstrates constructive and destructive wave interference with sixfold symmetry."
  },

  // Parametric & Classical Surfaces
  {
    id: "torus-ring",
    name: "Torus Upper Surface",
    category: "topology",
    expr: "sqrt(max(0, 9 - (sqrt(x^2 + y^2) - 4)^2))",
    badge: "Topology",
    description: "Upper surface of a torus with major radius R = 4 and minor radius r = 3.",
    mathInsight: "Genus-1 manifold with Euler characteristic χ = 0."
  },
  {
    id: "gaussian-soliton",
    name: "2D Gaussian Surface",
    category: "topology",
    expr: "4*exp(-(x^2 + y^2)/4)",
    badge: "Probability",
    description: "Bivariate Gaussian bell surface 4·exp(-(x² + y²)/4) centered at the origin.",
    mathInsight: "Symmetric exponential decay used in probability density functions and kernel regression."
  },
  {
    id: "gravity-funnel",
    name: "Inverse-Radius Funnel",
    category: "topology",
    expr: "-3 / (sqrt(x^2 + y^2) + 0.5)",
    badge: "Multivariable",
    description: "Radially symmetric potential well -3 / (sqrt(x² + y²) + 0.5) curving steeply at the center.",
    mathInsight: "Regularized 1/r radial profile with continuous gradient across the origin."
  },
  {
    id: "animated-lattice",
    name: "Parametric Frequency Lattice (a)",
    category: "topology",
    expr: "sin(a*x)*cos(a*y)",
    badge: "Parametric",
    description: "Periodic wave surface where parameter a controls spatial frequency.",
    mathInsight: "Move or play the slider for a to watch the spatial frequency change."
  },
  {
    id: "traveling-wavepacket",
    name: "Localized Traveling Wave (a)",
    category: "topology",
    expr: "cos(a*x - y) * exp(-(x^2 + y^2)/8)",
    badge: "Parametric",
    description: "Cosine wave modulated by a Gaussian envelope and phase parameter a.",
    mathInsight: "Shows how a Gaussian envelope confines higher-frequency oscillations."
  },
  {
    id: "breather-soliton",
    name: "Modulated Cosine Surface (a)",
    category: "topology",
    expr: "2 * a * cos(sqrt(x^2 + y^2)) * exp(-abs(x)/2)",
    badge: "Parametric",
    description: "Damped radial cosine wave scaled vertically by parameter a.",
    mathInsight: "Use parameter a to vary oscillation amplitude and invert phase."
  },
];

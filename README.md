# 🧮 MathOML — Mathematical & Machine Learning Studio

[![Next.js](https://img.shields.io/badge/Next.js-16.1.1-black?style=flat&logo=next.js)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.0.0-61DAFB?style=flat&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue?style=flat&logo=typescript)](https://www.typescriptlang.org/)
[![Express](https://img.shields.io/badge/Express-4.21-lightgrey?style=flat&logo=express)](https://expressjs.com/)
[![Plotly](https://img.shields.io/badge/Plotly.js-WebGL_2D%2F3D-3F4F75?style=flat&logo=plotly)](https://plotly.com/javascript/)
[![License](https://img.shields.io/badge/License-MIT-green.svg?style=flat)](LICENSE)

**MathOML** is an interactive mathematical computing, machine learning simulation, and automated exploratory data analysis studio. Crafted with **Next.js 16**, **React 19**, **TypeScript**, and **Express**, the platform combines an Apple & Notion-inspired luxury user interface with a full Computer Algebra System (CAS), interactive 2D/3D loss surface optimizers, intelligent mathematical and matrix OCR, and an **Automated EDA Studio** featuring WebGL visualizations, statistical inference, interactive cleaning pipelines, and PDF reporting.

---

## 📑 Table of Contents

- [System Architecture](#-system-architecture)
- [Automated EDA Pipeline](#-automated-eda-pipeline)
- [Design & User Interface Architecture](#-design--user-interface-architecture)
- [Core Workspaces & Capabilities](#-core-workspaces--capabilities)
  - [1. Automated Exploratory Data Analysis (EDA) Studio](#1-automated-exploratory-data-analysis-eda-studio)
  - [2. Machine Learning Arena & Reinforcement Learning](#2-machine-learning-arena--reinforcement-learning)
  - [3. Photometric Math OCR & Matrix Solver](#3-photometric-math-ocr--matrix-solver)
  - [4. Computer Algebra System (CAS)](#4-computer-algebra-system-cas)
- [Repository Structure](#-repository-structure)
- [REST API Reference](#-rest-api-reference)
- [Getting Started](#-getting-started)
  - [Prerequisites](#prerequisites)
  - [Installation & Local Setup](#installation--local-setup)
  - [Monorepo Command Reference](#monorepo-command-reference)
- [Technology Stack](#-technology-stack)
- [License](#-license)

---

## 🏛️ System Architecture

MathOML uses a decoupled two-tier monorepo architecture designed for independent continuous deployment:

```mermaid
flowchart TD
    subgraph Client["Client Tier (User Browser)"]
        UI["React 19 Application (Next.js 16 App Router)"]
        Plotly["Plotly.js 2D/3D WebGL Canvas"]
        PDF["Typst PDF Report Engine (WebAssembly in a Web Worker)"]
        Worker["Client Fallback Worker (Tesseract.js / PapaParse)"]
    end

    subgraph Frontend["Frontend Tier (Vercel)"]
        AppRouter["Next.js App Router (SSR & Static Assets)"]
        APIProxy["Fallback EDA API Route (/api/eda/upload)"]
    end

    subgraph Backend["Backend Tier (Render Web Service)"]
        Express["Express 4 REST Server"]
        OCR["Tesseract OCR & Matrix Extractor"]
        EDA["Statistical Profiling & Cleaning Engine"]
        SessionStore["In-Memory EDA Session Store"]
    end

    UI --> AppRouter
    UI --> Plotly
    UI --> PDF
    UI -.->|"Offline / Standalone Fallback"| Worker
    UI -->|"HTTP API Requests (CORS)"| Express
    Express --> OCR
    Express --> EDA
    EDA <--> SessionStore
    AppRouter --> APIProxy
```

---

## 🔄 Automated EDA Pipeline

The Automated EDA Studio ingests tabular CSV, TSV, and JSON data, infers schemas, computes descriptive statistics, renders interactive 2D and 3D visual representations, runs statistical tests and predictive models, applies data transformations with history tracking, and exports analysis reports. Every step runs in the browser, so the data never leaves the device:

```mermaid
flowchart LR
    A["File Ingestion (CSV, TSV, JSON / Reference Datasets)"] --> B["Schema & Type Inference (Numeric, Categorical, Datetime)"]
    B --> C["Statistical Profiling Engine (Central Tendencies, IQR, Skewness)"]
    C --> D["Automated Insights Engine (Pattern Detection & Data Health)"]
    D --> E["Plotly Visualization Suite (10 3D WebGL Plots & 38 2D Statistical Charts)"]
    E --> H["Analysis Suite (Hypothesis Tests, Clustering, Predictive Models, Forecasting)"]
    H --> F["Data Preparation Studio (Imputation, Outlier Treatment, Scaling, Encoding)"]
    F --> G["Export Engine (PDF Report, CSV, JSON, Jupyter Notebook, Python Script)"]
    F -.->|"Undo / Redo / Reset"| C
```

---

## 🎨 Design & User Interface Architecture

The MathOML interface merges **Apple hardware design restraint** and **Notion workspace minimalism**:

- **Default Clean Canvas**: Launches with the sidebar collapsed, providing a distraction-free full-width canvas. The workspace navigation sidebar can be opened on demand via the header toggle or keyboard shortcut (`⌘\` / `Ctrl+\`).
- **Luxury Typography**: Features `Plus Jakarta Sans` for geometric precision, `Instrument Serif` for editorial brand elegance, and `JetBrains Mono` for mathematical accuracy.
- **Frosted Glass & Claymorphism**: Multi-stop radial atmospheric backdrops with frosted glass refraction (`backdrop-blur-2xl`), subtle inner bevels, and tactile clay surface cards.
- **Keynote Scroll Choreography**: Framer Motion scroll-linked transitions (`APPLE_EASE = [0.22, 1, 0.36, 1]`) fluidly glide elements between the hero stage, tactile metric ribbons, and bento workspace cards.

---

## ✨ Core Workspaces & Capabilities

### 1. Automated Exploratory Data Analysis (EDA) Studio

The Automated EDA Studio provides end-to-end dataset profiling, statistical evaluation, 2D/3D visualizations, predictive modelling, data preparation, and automated reporting.

#### A. File Ingestion & Automated Schema Understanding
- Opens CSV, TSV, and JSON files up to **15 MB** or a pasted table, as well as eight reference datasets (Shop sales, Diabetes, Iris, Wine, Titanic, Housing, Cardiovascular, Vector field). Files are read in the browser and never uploaded.
- Automatic detection of delimiter, character encoding, and header alignment.
- Automatic column type categorization:
  - **Numerical columns** (integer, float)
  - **Categorical columns** (nominal, ordinal)
  - **Datetime & Boolean columns**
- Immediate data health check: a quality score, missing values and what they depend on, duplicate rows, and one-click fixes.

#### B. Statistical Inference & Distribution Profiling
- **Descriptive Statistics**: Mean, median, mode, sample variance, standard deviation, and standard error.
- **Distribution Shape**: Interquartile range (IQR), skewness, and excess kurtosis.
- **Multivariate Association**: Pearson and Spearman correlation, correlation ratio, and Cramér's V between any two kinds of column, as a matrix and as a network.
- **Hypothesis Tests**: The studio picks the test that fits the data, explains why, and reports the effect size.

#### C. Plotly.js 2D & 3D WebGL Visualizations
- **10 Three-Dimensional WebGL Visualizations**: scatter, bubble, line, density, surface, mesh, volume, isosurface, cones, and streamtubes.
- **38 Two-Dimensional Statistical Plots**, including:
  - Histograms, density curves, box, violin, raincloud, and ridgeline plots
  - Scatter plots with trend lines, hexbins, density contours, and pair plots
  - Heatmaps, treemaps, sunbursts, Sankey and parallel coordinates diagrams
  - Time series, seasonal cycles, and calendar heatmaps
- Scatter and bubble charts, in 2D and 3D, can play through a column such as time. Every chart can be pinned to a board and copied as Python code.

#### D. Interactive Data Preparation Studio
- **20 kinds of steps**, each with a live preview: imputation, outlier treatment, scaling and transforms, encoding, formulas, date parts, grouping, filtering, and more.
- **Pipeline History**: Full undo, redo, and reset stack with state preservation. Every step is exported as pandas code.

#### E. Patterns, Models & Forecasting
- **Dimensionality Reduction**: PCA and t-SNE.
- **Clustering & Anomalies**: K-means, hierarchical (Ward), and DBSCAN clustering, and an isolation forest for unusual rows.
- **Predictive Models**: Linear or logistic regression, decision tree, random forest, and gradient boosting, compared with a simple baseline through cross-validation.
- **Time Series**: Trend, seasonality, unusual points, and a Holt–Winters forecast tested on held-out data.

#### F. Designed PDF Report
- Typeset in the browser with [Typst](https://typst.app/) compiled to WebAssembly. The engine is downloaded once, and the data stays on the device.
- Tells the story of the dataset in plain language: key findings, relationships, groups, time patterns, predictions, similar rows, the user's own charts, next steps, and a full reference section.
- Vector charts, embedded fonts, bookmarks, internal links, searchable text, and accessibility tags.

---

### 🧠 2. Machine Learning Arena & Reinforcement Learning

Interactive visual simulations of foundational machine learning algorithms:

- **Supervised Learning**:
  - **Linear Regression**: Ordinary Least Squares (OLS) closed-form calculation alongside iterative gradient descent updates.
  - **Logistic Regression**: Sigmoid activation function, dynamic decision boundary lines, and binary cross-entropy loss tracking.
  - **Support Vector Machines (SVM)**: Maximum-margin hyperplanes, support vector identification, and soft-margin slack ($\xi_i$).
- **Unsupervised Learning**:
  - **K-Means Clustering**: Step-by-step centroid updates with dynamic Voronoi cell partitioning.
  - **Principal Component Analysis (PCA)**: Covariance matrix eigenvalue decomposition and data projection along primary variance axes.
- **Reinforcement Learning**:
  - **Tabular Q-Learning**: Real-time agent training in a Gridworld environment displaying live Q-tables, $\epsilon$-greedy exploration curves, and cumulative reward tracking.

---

### 📷 3. Photometric Math OCR & Matrix Solver

- **Worksheet Question Segmentation**: Intelligently parses multi-part homework sheets and exams, segmenting questions by numbering formats (`1.`, `2.`, `Q1:`, `a)`, `(i)`).
- **Matrix Recognition**:
  - Detects 2D bracketed numbers and structured numerical grids.
  - Formats detected matrices into standard LaTeX (`\begin{pmatrix} ... \end{pmatrix}`).
  - Automatically routes recognized matrices directly into linear algebra solvers for determinants, inverses, eigenvalues, and rank.
- **Mathematical Formula Recognition**: Detects fractions, exponents, radicals, calculus notations, and Greek characters.
- **Dual Processing Architecture**: Runs client-side via Web Workers or offloads to the Express backend for server-side Tesseract execution.
- **Live KaTeX Typesetting**: Immediate mathematical rendering of recognized expressions alongside step-by-step analytical solutions.

---

### 🧮 4. Computer Algebra System (CAS)

Over 25 dedicated mathematical instruments:

- **Calculus**:
  - Derivatives of arbitrary order with step-by-step product, quotient, and chain rule breakdowns.
  - Definite and indefinite integrals with antiderivative verification.
  - Two-sided limits, continuity checks, and L'Hôpital's rule application.
  - Multivariable partial derivatives and Taylor / Maclaurin polynomial series expansions.
- **Linear Algebra**: Matrix multiplication, transposition, cofactor expansion determinants, Gauss-Jordan elimination for matrix inverses, and characteristic polynomial eigenvalue solvers.
- **Differential Equations (ODEs)**: Analytical solvers for separable, linear first-order, and second-order linear ODEs with constant coefficients; numerical integration via 4th-order Runge-Kutta (RK4).
- **Vector Calculus**: Gradient ($\nabla f$), divergence ($\nabla \cdot \mathbf{F}$), and curl ($\nabla \times \mathbf{F}$) across 2D and 3D scalar and vector fields.
- **Graphing Calculators**:
  - **2D Function Grapher**: Function curve plotting, tangent line computation, root finding, and definite integral shading.
  - **3D Surface Grapher**: Interactive surface plotting with Orbit camera controls, directional lighting, and wireframe options.

---

## 📁 Repository Structure

The project is structured as a two-folder monorepo:

```
mathlab-project/
├── backend/                      # Express & Node.js API Service
│   ├── src/
│   │   ├── eda-engine.ts         # Statistical profiler, data cleaning & CSV engine
│   │   ├── ocr.ts                # Tesseract OCR & matrix extraction pipeline
│   │   └── server.ts             # Express REST API routes, session manager & middleware
│   ├── package.json              # Backend dependencies (Express, Multer, Tesseract, PapaParse)
│   └── tsconfig.json             # TypeScript configuration for Node.js
│
├── frontend/                     # Next.js 16 Web Application
│   ├── src/
│   │   ├── app/                  # Next.js App Router (pages, layout, fallback API routes)
│   │   ├── components/
│   │   │   ├── eda/              # Automated EDA Studio: pages, 48 chart types & code export
│   │   │   │   └── EdaStudio.tsx             # Studio shell, file opening & exports
│   │   │   ├── tools/            # Math, ML, and EDA interactive instruments
│   │   │   │   ├── EDAPipelineSimulator.tsx  # 5-stage animated cleaning simulator
│   │   │   │   └── ...                       # 25+ CAS & Machine Learning tools
│   │   │   └── ui/               # Accessible UI components & clay/glass primitives
│   │   └── lib/
│   │       ├── math/             # CAS solvers & statistics engines
│   │       │   └── eda-*.ts      # Profiling, tests, patterns, models, forecasting & preparation
│   │       ├── report/           # PDF report: story writer, chart drawing & typesetting workers
│   │       └── utils.ts          # Styling and general helper utilities
│   ├── public/report/            # PDF report template (Typst) & fonts
│   ├── package.json              # Frontend dependencies (React 19, Plotly, Typst, KaTeX)
│   └── next.config.ts            # Next.js build and Webpack configuration
│
├── package.json                  # Root monorepo workspace scripts
└── README.md                     # Project documentation
```

---

## 🔌 REST API Reference

The backend Express service exposes the following endpoints:

| Method | Endpoint | Description | Payload / Parameters |
|---|---|---|---|
| `GET` | `/health` | Service health check and uptime monitor | None |
| `POST` | `/api/ocr` | Mathematical formula & matrix OCR extraction | `{ "image": "data:image/...;base64,..." }` |
| `POST` | `/api/eda/upload` | Multipart CSV upload, validation & initial profiling | `multipart/form-data` with field `file` |
| `POST` | `/api/eda/analyze` | Generates statistical profile & data insights | `{ "sessionId": "..." }` or `{ "csvText": "..." }` |
| `POST` | `/api/eda/transform` | Applies data cleaning transformation to active dataset | `{ "sessionId": "...", "action": "...", "column": "...", "params": {} }` |
| `GET` | `/api/eda/export/csv` | Streams cleaned dataset as downloadable CSV | Query parameter `?sessionId=...` |

---

## 🚀 Getting Started

### Prerequisites

- **Node.js**: v18.18.0 or newer (tested on Node v20 LTS & v22 LTS)
- **npm**: v9 or newer

### Installation & Local Setup

1. **Clone the repository**:
   ```bash
   git clone https://github.com/ayushshaury/MathOML-Lab.git
   cd mathlab-project
   ```

2. **Install all dependencies** across both frontend and backend:
   ```bash
   npm run install:all
   ```

3. **Start local development servers**:

   Start the Next.js frontend:
   ```bash
   npm run dev
   ```
   The application will be available at [http://localhost:3000](http://localhost:3000).

   In a separate terminal, start the Express backend:
   ```bash
   npm run backend:dev
   ```
   The API will be available at [http://localhost:10000](http://localhost:10000).

---

### Monorepo Command Reference

All root scripts coordinate both directories:

| Command | Action |
|---|---|
| `npm run dev` | Runs the Next.js frontend development server on port 3000 |
| `npm run build` | Compiles the production Next.js frontend bundle (`next build --webpack`) |
| `npm run start` | Runs the production Next.js frontend server on port 3000 |
| `npm run lint` | Runs ESLint across the frontend codebase |
| `npm run backend:dev` | Runs the Express backend server with hot-reload via `tsx watch` |
| `npm run backend:build` | Compiles backend TypeScript to production JavaScript (`dist/`) |
| `npm run backend:start` | Runs the compiled backend server (`node dist/server.js`) |
| `npm run install:all` | Executes `npm install` in both `frontend/` and `backend/` |

---

## 🧰 Technology Stack

| Domain | Technologies & Libraries |
|---|---|
| **Frontend Framework** | [Next.js 16](https://nextjs.org/) (App Router), [React 19](https://react.dev/), [TypeScript 5](https://www.typescriptlang.org/) |
| **Styling & Components** | [Tailwind CSS 4](https://tailwindcss.com/), [Radix UI](https://www.radix-ui.com/), [Lucide React](https://lucide.dev/), [Framer Motion](https://www.framer.com/motion/) |
| **Visualization & Charts** | [Plotly.js](https://plotly.com/javascript/) (WebGL 3D & 2D), [Recharts](https://recharts.org/), Canvas 2D |
| **Mathematical CAS** | [Math.js](https://mathjs.org/), [Nerdamer](https://nerdamer.com/), [KaTeX](https://katex.org/) |
| **Data & Statistical Profiling** | [PapaParse](https://www.papaparse.com/), Custom Statistical & Transformation Engines |
| **Reporting & Export** | [Typst](https://typst.app/) through [typst.ts](https://github.com/Myriad-Dreamin/typst.ts) (WebAssembly) |
| **Backend & OCR** | [Express 4](https://expressjs.com/), [Multer](https://github.com/expressjs/multer), [Tesseract.js](https://tesseract.projectnaptha.com/), [CORS](https://github.com/expressjs/cors) |
| **Deployment Targets** | [Vercel](https://vercel.com) (Frontend), [Render](https://render.com) (Backend Web Service) |

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).

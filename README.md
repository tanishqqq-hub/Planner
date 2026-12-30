# Life Planner

**A private, local-first workspace for planning your day and building healthier routines.**

Life Planner brings tasks, habits, goals, wellness tracking, journaling, and progress insights into one responsive application. Your planner works against local browser storage, with optional account-backed synchronization across devices.

<p align="center">
  <a href="https://planner-mijp.onrender.com/"><strong>Open the live app</strong></a>
  &nbsp;·&nbsp;
  <a href="#screenshots">View screenshots</a>
  &nbsp;·&nbsp;
  <a href="#getting-started">Run locally</a>
</p>

## What you can do

- **Plan the day:** Capture tasks and activities, review priorities, and navigate a calendar in month, week, day, or agenda views.
- **Build consistency:** Track habits and goals over time.
- **Look after your health:** Log workouts, meals, water, and sleep. Nutrition search combines the built-in Indian food catalog with Open Food Facts and, when configured, USDA FoodData Central.
- **Focus and learn:** Use a focus timer, track reading progress, and keep a personal journal.
- **Understand progress:** Review trends and summaries across planning, habits, focus, fitness, nutrition, hydration, sleep, reading, and goals.
- **Keep control of your data:** Start with an empty planner, optionally load sample data from Settings, and export or import planner data with validation.

## Screenshots

The screenshots below follow the sequence provided: signup or signin , daily overview, calendar, nutrition, reading and analytics.

### 1. Sign-in

Create an account or sign in to enable account-backed sync.

<p align="center"><img src="docs/screenshots/06-sign-in.png" alt="Life Planner sign-in screen" width="100%"></p>


### 2. Daily overview

Daily progress, agenda, priorities, habits, and wellness summaries in one view.

<p align="center"><img src="docs/screenshots/01-dashboard.png" alt="Life Planner daily dashboard" width="100%"></p>

### 3. Calendar

Review planned work and activity across the month, with controls for other calendar views.

<p align="center"><img src="docs/screenshots/02-calendar.png" alt="Life Planner calendar month view" width="100%"></p>

### 4. Nutrition

Track meal entries and nutrition targets, and search the food database.

<p align="center"><img src="docs/screenshots/03-nutrition.png" alt="Life Planner nutrition tracking and food search" width="100%"></p>

### 5. Reading

Record books and reading sessions, monitor page progress, and see reading streaks.

<p align="center"><img src="docs/screenshots/04-reading.png" alt="Life Planner reading progress" width="100%"></p>

### 6. Analytics

See a date-range summary of activity and wellness metrics.

<p align="center"><img src="docs/screenshots/05-analytics.png" alt="Life Planner analytics dashboard" width="100%"></p>


## Architecture

Life Planner follows a **local-first, layered architecture** built around a modular React frontend and a Node.js backend. It separates presentation, business logic, data persistence, and external integrations to maintain modularity, reliability, and scalability.

### System Architecture

```mermaid
flowchart TB
    USER(["User"])

    subgraph FRONTEND["PRESENTATION LAYER"]
        direction TB
        APP["React 18 + TypeScript<br/>Application Shell & Routing"]
        FEATURES["Feature Modules<br/>Dashboard · Tasks · Calendar<br/>Habits · Goals · Fitness<br/>Nutrition · Reading · Journal · Analytics"]
        STATE["Application State<br/>Authentication · Sync Status · UI State"]
        APP --> FEATURES --> STATE
    end

    subgraph APPLICATION["APPLICATION & DOMAIN LAYER"]
        direction TB
        SERVICES["Application Services<br/>Planner · Habits · Goals · Wellness"]
        DOMAIN["Domain Logic<br/>Business Rules · Validation<br/>Date Handling · Calculations"]
        ANALYTICS["Analytics Engine<br/>Progress · Streaks · Trends · Aggregations"]
        SERVICES --> DOMAIN --> ANALYTICS
    end

    subgraph DATA["LOCAL DATA & SYNC LAYER"]
        direction TB
        REPO["Repository Layer"]
        IDB[("IndexedDB<br/>Local Planner Database")]
        SYNC["Synchronization Engine<br/>Snapshot Merge · Conflict Resolution<br/>Timestamp Tracking · Deletion Tombstones"]
        REPO <--> IDB
        REPO <--> SYNC
    end

    subgraph BACKEND["BACKEND — MODULAR MONOLITH"]
        direction TB
        API["Express REST API"]
        MIDDLEWARE["Middleware<br/>Authentication · Request Handling"]
        AUTH["Authentication Module<br/>Signup · Login · Session Management"]
        SYNCSVC["Cloud Synchronization Module"]
        FOODSVC["Nutrition Integration Module<br/>Search · Food Details · Caching"]

        API --> MIDDLEWARE
        MIDDLEWARE --> AUTH
        MIDDLEWARE --> SYNCSVC
        MIDDLEWARE --> FOODSVC
    end

    subgraph CLOUD["CLOUD PERSISTENCE"]
        direction TB
        PG[("Neon PostgreSQL")]
        ACCOUNTS["User Accounts"]
        RECORDS["Planner Snapshots<br/>JSONB Records"]
        SETTINGS["User Settings"]
        PG --- ACCOUNTS
        PG --- RECORDS
        PG --- SETTINGS
    end

    subgraph PROVIDERS["EXTERNAL DATA PROVIDERS"]
        OFF["Open Food Facts API"]
        USDA["USDA FoodData Central<br/>(Optional API Key)"]
        CATALOG["Bundled Food Catalogs"]
    end

    USER --> APP
    STATE --> SERVICES
    ANALYTICS --> REPO
    REPO <--> SYNC
    SYNC <-->|"HTTPS / JSON"| API

    AUTH --> ACCOUNTS
    SYNCSVC --> RECORDS
    SYNCSVC --> SETTINGS

    FOODSVC --> OFF
    FOODSVC --> USDA
    FOODSVC --> CATALOG

    style FRONTEND fill:#eaf2ff,stroke:#4285f4,color:#172554
    style APPLICATION fill:#eaf8ef,stroke:#34a853,color:#14532d
    style DATA fill:#fff5e6,stroke:#f59e0b,color:#78350f
    style BACKEND fill:#f3eaff,stroke:#9333ea,color:#581c87
    style CLOUD fill:#e6f5ff,stroke:#0284c7,color:#0c4a6e
    style PROVIDERS fill:#fcecf3,stroke:#ec4899,color:#831843
```

### Data Flow

Life Planner uses a local-first data strategy to ensure planner interactions remain responsive without requiring constant network connectivity.

1. **User Interaction:** Users interact with planner modules through the React application.
2. **Business Logic:** Application services execute domain operations, calculations, and validation.
3. **Local Persistence:** Planner records are stored in IndexedDB through the repository layer.
4. **Cloud Synchronization:** Authenticated users synchronize planner snapshots with the backend through REST API endpoints.
5. **Conflict Resolution:** Synchronization uses record timestamps, snapshot merging, and deletion tombstones to propagate changes across devices.
6. **Cloud Storage:** Neon PostgreSQL persists account information, planner snapshots, and user settings.

### Synchronization Strategy

| Component | Responsibility |
|---|---|
| IndexedDB | Primary local planner persistence |
| Repository Layer | Abstracts local data access |
| Sync Engine | Coordinates local and cloud synchronization |
| Snapshot Merge | Combines planner changes |
| Timestamps | Helps determine the latest record version |
| Deletion Tombstones | Propagates deleted records across devices |
| Neon PostgreSQL | Persistent cloud-backed storage |

### Security & Reliability

- **Password Security:** User passwords are stored as bcrypt hashes.
- **Session Management:** Authentication uses signed, HTTP-only session cookies.
- **Server-side Secrets:** Database credentials and external provider API keys remain on the server.
- **Local-first Availability:** Core planner functionality uses browser-based persistence.
- **Data Portability:** Users can export and import planner data with validation.
- **Database Persistence:** Neon PostgreSQL provides cloud-backed account and synchronization storage.
- **Graceful Provider Handling:** Missing or unavailable nutrition data is represented explicitly rather than treated as zero or an unsuccessful search.

### Architectural Design Principles

| Principle | Implementation |
|---|---|
| Local-first | IndexedDB-based persistence |
| Modular Design | Independent planner feature modules |
| Separation of Concerns | Presentation, domain, and infrastructure layers |
| Data Portability | Import and export functionality |
| Extensibility | Independent nutrition provider integrations |
| Maintainability | TypeScript, modular services, and repository abstraction |
| Cross-device Access | Account-backed cloud synchronization |

**Architecture Pattern:** Layered Architecture + Modular Monolith + Local-first Data Synchronization.

### Data and sync model

- The client persists planner records in **IndexedDB** and runs domain operations in the browser.
- After sign-in, client changes are pushed to the API. The sync flow merges snapshots, uses record timestamps to resolve updates, and carries deletion tombstones so deletions can propagate between devices.
- The deployed app uses **Neon PostgreSQL** for account and sync data. Authentication uses bcrypt password hashes and a signed, HTTP-only session cookie.
- Food-provider credentials, including the optional USDA key, are configured on the server and are not sent to the browser.
- Without `DATABASE_URL` and `JWT_SECRET`, account authentication and cloud sync are unavailable. Configure both to use the signed-in application.

## Technology

| Area | Technologies |
|---|---|
| Client | React 18, TypeScript, Vite, React Router |
| Local persistence | IndexedDB via `idb` |
| API | Node.js, Express, TypeScript |
| Account and cloud storage | Neon PostgreSQL, `pg`, bcryptjs, JSON Web Tokens |
| Food data | Bundled catalogs, Open Food Facts, optional USDA FoodData Central |
| Quality | ESLint, TypeScript, Vitest, Playwright |

## Getting started

### Requirements

- Node.js and npm
- PostgreSQL for account sign-in and cloud sync

### Install and configure

From the repository root:

```bash
npm install
```

Copy `.env.example` to `.env` and set the server-side values. For account sign-in and cloud sync, `DATABASE_URL` should point to your PostgreSQL database (the hosted app uses Neon):

```dotenv
DATABASE_URL=your-postgresql-connection-string
JWT_SECRET=use-a-long-random-secret
USDA_API_KEY=
```

`DATABASE_URL` and `JWT_SECRET` are required for sign-up, sign-in, and cloud sync. `USDA_API_KEY` is optional; food search uses Open Food Facts and the bundled catalog without it. Keep real credentials out of source control.

### Start the development app

```bash
npm run dev
```

Open the Vite client at **http://localhost:5173**. The client proxies `/api` requests to the Express API at **http://localhost:8787**.

## Commands

Run these commands from the repository root:

| Command | Description |
|---|---|
| `npm run dev` | Start the API and Vite development server together |
| `npm run build` | Type-check and build the client and server |
| `npm start` | Start the production server; it serves `client/dist` when present |
| `npm run typecheck` | Type-check client and server |
| `npm run lint` | Run ESLint with warnings treated as errors |
| `npm test` | Run client and server Vitest suites |
| `npm run test:e2e` | Run Playwright end-to-end tests |
| `npm run verify` | Run lint, type-check, unit tests, and production build |

The end-to-end setup starts the client dev server and mocks auth, sync, and food APIs. Install Playwright's Chromium browser if it is not already available:

```bash
npx playwright install chromium
npm run test:e2e
```

## API overview

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/health` | Report API and provider configuration |
| `POST` | `/api/auth/signup` | Create an account and session |
| `POST` | `/api/auth/login` | Sign in |
| `POST` | `/api/auth/logout` | Clear the session cookie |
| `GET` | `/api/auth/me` | Return the signed-in account |
| `GET`, `PUT` | `/api/sync` | Read or merge the authenticated account's planner snapshot |
| `GET` | `/api/food/search?q=...` | Search food sources |
| `GET` | `/api/food/detail?source=...&id=...` | Load a food record's nutrition details |

## Deployment

The hosted application is available at **[planner-mijp.onrender.com](https://planner-mijp.onrender.com/)**. Its account authentication and cross-device sync use **Neon PostgreSQL**; passwords are stored as bcrypt hashes, while the session is carried in a signed HTTP-only cookie.

For a Node-based deployment, build with `npm run build` and start with `npm start`. Configure `DATABASE_URL` (the Neon connection string) and `JWT_SECRET` in the hosting provider's environment settings to enable accounts and sync; configure `USDA_API_KEY` only if USDA search is needed. The server uses the platform-provided `PORT` when available.

## Repository layout

```text
client/
  src/
    app/          Application shell, navigation, and date context
    auth/         Client authentication and sync state
    db/           IndexedDB store and cloud-sync orchestration
    domain/       Planner types and business logic
    features/     Planner pages
    tests/        Client unit tests
server/
  src/            Express API, authentication, sync, and food providers
  tests/          Server unit tests
e2e/              Playwright browser tests
docs/screenshots/ README product screenshots
```

## Product principles

- Keep planner interactions local-first and responsive.
- Do not seed demo data unless the user opts in.
- Use local calendar dates consistently.
- Represent missing nutrition data as unavailable instead of inventing values.
- Surface food-provider outages as unavailable results, not as evidence that no match exists.
- Keep provider secrets on the server.

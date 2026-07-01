# AI Notes: Development & Collaboration Report

This document details the development collaboration, engineering decisions, and compile-time troubleshooting cycles during the building of Aegis RAG.

---

## 👥 AI Collaboration & Split of Work

- **Developer (User)**: Provided project scoping, API credentials (Clerk, Supabase, Google AI Studio), and specified core package choices (`pdf-parse`, `pg`, Tailwind CSS).
- **AI Assistant (Antigravity)**: Coded the multi-tenant grounded query controller, implemented the Zod-validated tool-calling loop, designed the glassmorphism dashboard, and performed deep system-level debugging of compilation and path resolution errors under Next.js Turbopack.

---

## 🛠️ Key Engineering Decisions

### 1. Database-Level Tenancy Isolation
To prevent any cross-tenant data leaks, isolation is enforced directly inside the `pgvector` query rather than filtering in application memory.
*   **Query Filtering**: Custom SQL functions enforce `workspace_id = $1` inside the `WHERE` clause during similarity searches.
*   **HNSW Indexing**: A Hierarchical Navigable Small World (HNSW) index using cosine distance operator `vector_cosine_ops` was built on the shared vector table to ensure query times scale logarithmically, even as the database size increases.
*   **Atomic Cascading Deletes**: Rather than writing complex database deletion scripts, all child tables (`documents`, `document_chunks`, `tasks`, `tool_logs`, `messages`) were created with `ON DELETE CASCADE` referencing the `workspaces(id)` table. Deleting a workspace row automatically and cleanly deletes all corresponding assets in a single, safe transaction.

### 2. Custom Recursive Character Splitter
To keep the application bundle light and avoid heavy dependencies, we wrote a native TypeScript recursive text splitter:
*   It recursively divides document text by paragraphs (`\n\n`), lines (`\n`), spaces (` `), and characters sequentially.
*   Enforces a strict chunk size limit of `800` characters with a `150` character overlap to preserve semantic cohesion.

### 3. Zod-Validated Tool-Calling
To prevent the LLM from executing invalid database mutations or making shell inject calls, tool arguments are parsed against strict Zod schemas (`saveTaskSchema` and `sendDiscordSummarySchema`) inside the API loop before execution.

---

## 🐛 The Hardest Bugs & Resolutions

### 1. Next.js Turbopack Project Root Hijack (Routing 404s)
*   **What it got wrong**: Next.js compiled the home page `/` but returned `404 Not Found` for all API endpoints (`/api/workspaces`, `/api/docs`, etc.), despite files being present.
*   **How we noticed**: We saw compiler warnings stating:
    `We detected multiple lockfiles and selected the directory of C:\Users\ayush\package-lock.json as the root directory.`
*   **How we fixed it**: A stray `package-lock.json` file was sitting in the user's home folder (`C:\Users\ayush\`). Next.js's Turbopack walked up the folder hierarchy, matched the lockfile, and assumed the home directory was the project workspace root, breaking file-resolution paths. We ran `Remove-Item` on the stray home directory lockfile and restarted the dev server, which restored normal routing compilation.

### 2. `pdf-parse` Worker ESM Loader / Dynamic Require Crash
*   **What it got wrong**: The modern `pdf-parse` version (v2.4.5) crashed during Next.js compilation with the error:
    `Ingest document error: Error: Setting up fake worker failed: "Cannot find module as expression is too dynamic".`
*   **How we noticed**: Turbopack does not compile dynamic imports/requires at runtime. Because `pdfjs-dist` (which `pdf-parse` uses internally) failed to load its worker file, it fell back to a main-thread "fake worker" which triggered `require('./pdf.worker.js')`, crashing the server.
*   **How we fixed it**: We implemented two changes:
    1.  **Downgraded to `pdf-parse@1.1.1`**: This version is fully self-contained and does not spawn external worker threads.
    2.  **Direct Internal Require**: The CJS entrypoint (`index.js`) of `pdf-parse` contains a buggy debug block that triggers `readFileSync` on a test file. Because bundlers mock `module.parent` as undefined, this debug block always executed and crashed the server. We bypassed it completely by importing the internal parser file directly:
        `const pdf = require('pdf-parse/lib/pdf-parse.js');`

### 3. Supabase Singapore Instance IPv6 Connection Timeout
*   **What it got wrong**: Connection handshakes to the Supabase Postgres database timed out on startup.
*   **How we noticed**: Supabase free tier instances are hosted on IPv6-only containers. Since the local ISP/network does not support IPv6 routing, direct connections to the database host failed.
*   **How we fixed it**: We modified the `.env` database connection URI to route through Supabase's dual-stack **Session Pooler** (`aws-1-ap-southeast-1.pooler.supabase.com:5432`). The pooler handles IPv4-to-IPv6 translation seamlessly, instantly resolving the connection timeout.

### 4. Gemini SDK Type Checking Failure
*   **What it got wrong**: Adding `outputDimensionality: 768` to project `gemini-embedding-001` vectors down to fit our schema caused a compilation crash.
*   **How we noticed**: The TypeScript build check complained that `outputDimensionality` is not a property of the `EmbedContentRequest` interface inside the `@google/generative-ai` SDK.
*   **How we fixed it**: While the REST API natively supports this property, the SDK type definitions missed it. We bypassed this by casting the request payload as `any` (`{ ... } as any`), allowing it to compile cleanly and run successfully.

---

## 📈 Future Enhancements
1.  **Hybrid Vector Search**: Combine postgres full-text TSVector search index alongside cosine distance embeddings.
2.  **Cross-Workspace Assets**: Support sharing a document across multiple workspaces without duplicating the chunks.

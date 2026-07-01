# AI Notes: Aegis RAG Development Report

Here is a breakdown of how the development went, key architectural decisions, and the main debugging blocks we hit during the build.

---

## Split of Work & AI Collaboration

I set the requirements, configured the API credentials (Clerk, Supabase, Google AI Studio), and decided on the primary stack choices (like using `pdf-parse` and pgvector). The AI acted as my primary pair-programmer—handling boilerplate, setting up the custom splitter logic, coding the tool-calling loop, and putting together the CSS dashboard. 

We spent a significant portion of our time working through TypeScript compilation issues and bundler path mismatches.

---

## Key Decisions & Rationale

### 1. Vector Search Isolation at the Database Level
We wanted to ensure that data from Workspace A could never leak into Workspace B. 
*   Instead of pulling text chunks into server memory and filtering them in Node.js, we filter by `workspace_id` directly in the SQL query's `WHERE` clause during the cosine similarity search.
*   We set up `ON DELETE CASCADE` constraints on the database schema. If a user deletes a workspace, Postgres automatically wipes out all its documents, text chunks, tasks, logs, and chat messages in a single atomic transaction.

### 2. Custom Recursive Splitter
We avoided importing heavy RAG frameworks (like LangChain or LlamaIndex) to keep the Next.js bundle light and avoid dependency hell. Writing a recursive character text splitter in plain TypeScript took less than 60 lines of code, supports configurable overlaps, and does not require complex configuration.

### 3. Zod-Validated Tool-Calling
To prevent the LLM from executing invalid database writes, we validate all tool arguments (like task titles) against Zod schemas. If the model passes a bad argument, the Zod parser catches it and feeds the validation error back to the model, allowing it to self-correct in the next turn before hitting the database.

---

## The Hardest Bugs We Solved

### 1. Next.js Turbopack Home Directory Hijack (API 404 Errors)
*   **The Issue**: The homepage loaded fine, but every API route (`/api/workspaces`, `/api/docs`, etc.) returned a `404 Not Found` error.
*   **The Cause**: Next.js printed a warning indicating that it detected multiple lockfiles and selected `C:\Users\ayush\package-lock.json` as the workspace root. Because there was a stray `package-lock.json` in my home directory, Turbopack assumed my entire user folder was a monorepo and ignored the local project's route directory structure.
*   **The Fix**: We deleted the stray lockfile in `C:\Users\ayush\` and restarted the dev server, which instantly fixed route compilation.

### 2. `pdf-parse` Worker ESM Loader / Dynamic Require Crash
*   **The Issue**: Modern versions of `pdf-parse` crashed the compiler with:
    `Ingest document error: Error: Setting up fake worker failed: "Cannot find module as expression is too dynamic".`
*   **The Cause**: The library attempts to load its pdf.worker script dynamically at runtime. Turbopack blocks dynamic requires.
*   **The Fix**: We downgraded to `pdf-parse@1.1.1` (fully self-contained, no worker threads). Additionally, the entrypoint of `pdf-parse` (`index.js`) contains a buggy debug block that triggers `readFileSync` on a test file. Because bundlers mock `module.parent` as undefined, this debug block always executed and crashed the server. We bypassed it completely by importing the internal parser file directly:
    `const pdf = require('pdf-parse/lib/pdf-parse.js');`

### 3. Supabase IPv6 Database Connection Timeouts
*   **What Went Wrong**: Direct connection handshakes to Supabase timed out on startup.
*   **The Cause**: Supabase free-tier database instances run in IPv6-only containers. Because my local ISP/network only routes IPv4, the socket connection failed.
*   **The Fix**: We modified our environment config to route database calls through Supabase's dual-stack connection pooler (`aws-1-ap-southeast-1.pooler.supabase.com:5432`), which supports IPv4.

### 4. Gemini SDK Type Checking Failure
*   **What Went Wrong**: Adding the `outputDimensionality` parameter to the Gemini embedding request threw a TypeScript error during build.
*   **The Cause**: The `@google/generative-ai` SDK (version `0.24.1`) does not list `outputDimensionality` on the `EmbedContentRequest` interface, despite the underlying REST API fully supporting it.
*   **The Fix**: We cast the request payload object as `any` (`{ ... } as any`), letting the project compile while successfully returning 768-dimension vectors from Google's servers.

---

## Future Improvements
*   **Hybrid Search**: Implement Postgres full-text search alongside the vector embeddings.
*   **Document Reuse**: Allow a single uploaded document to be linked to multiple workspaces without duplicating chunk rows in the database.

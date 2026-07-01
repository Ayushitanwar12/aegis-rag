# Aegis RAG: TypeScript Multi-Tenant Grounded Assistant

A full-stack, multi-tenant web application featuring an AI assistant grounded in user-uploaded documents. The application maintains strict workspace-level isolation using pgvector queries in a single, shared Supabase PostgreSQL database. The assistant can execute actions like task creation and Discord webhook summaries using Zod-validated tool-calling, with full execution logs for auditability.

---

## 🌟 Key Features

1. **Authentication (Clerk)**: Fully protected routing middleware. Users sign in using Clerk and toggle between multiple workspaces.
2. **Single Shared Vector Table**: All document chunks are stored in a single table `document_chunks` with `workspace_id` scoping filters.
3. **Strict Tenancy Isolation**: Cosine vector searches filter by `workspace_id` at the database query level, preventing any cross-tenant data leakage.
4. **PDF Extraction & Recursive Chunking**: Dynamic PDF text parsing (using `pdf-parse` page render listeners) coupled with a custom TypeScript Recursive Character Splitter (chunk size: 800, overlap: 150) to preserve context continuity.
5. **Grounded QA with Citation**: Answers are derived strictly from active workspace files. The assistant cites the document name and page indices (e.g., `[security.pdf, pg. 4]`) and returns a strict `"I don't know based on the uploaded documents."` refusal if missing context.
6. **Zod-Validated Tool-Calling**: Supports executing `save_task` (writing to the database) and `send_discord_summary` (sending summaries to Slack/Discord) in a loop, validating inputs against Zod schemas.
7. **Workspace Deletion (Cascading)**: You can delete workspaces directly from the sidebar. The Postgres database `ON DELETE CASCADE` rules automatically clean up all associated documents, embeddings, tasks, and message history.
8. **Observability Tabbed Panels**:
   - **Docs**: Upload files (live parsing status) and delete them.
   - **Tasks**: Kanban checklists created by the assistant (manually checkable).
   - **Tool Logs**: Audit trails showing parameters, status (`SUCCESS` / `FAILED`), and JSON database writes.
   - **Debug**: Proves vector isolation by printing exact retrieved chunks and similarity percentages.

---

## 🛠️ Technology Stack

- **Framework**: Next.js 15 (App Router, TypeScript)
- **Authentication**: Clerk (`@clerk/nextjs`)
- **Database & Vector Store**: Supabase PostgreSQL with `pgvector`
- **Text Extraction**: `pdf-parse` (lazy-loaded in Server API via `pdf-parse/lib/pdf-parse.js` to bypass CommonJS bundler crashes)
- **AI Engine**: Google Gemini SDK (`gemini-2.5-flash` for Chat/Tools, `gemini-embedding-001` with outputDimensionality 768 for vectors)
- **Validation**: Zod

---

## 🚀 Local Installation & Setup

### Prerequisites
- Node.js (v18 or higher)
- Google Gemini API Key (free from [Google AI Studio](https://aistudio.google.com/))
- Supabase account (free from [Supabase](https://supabase.com/))
- Clerk account (free from [Clerk](https://clerk.com/))

### Steps

1. **Clone or navigate** to the project directory:
   ```bash
   cd Assignment_ayushi
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Database Configuration**:
   - Copy the contents of the **[migration.sql](file:///c:/Users/ayush/.vscode/Assignment_ayushi/migration.sql)** file.
   - Go to your Supabase project dashboard -> **SQL Editor** -> **New Query**.
   - Paste the SQL script and click **Run** to set up the vector database, tables, indexes, and cascading delete rules.

4. **Configure Environment Variables**:
   Create a `.env` file in the root directory:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and fill out all keys:
   ```env
   # Port
   PORT=3000
   
   # Clerk Keys (Get from Clerk Dashboard -> API Keys)
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in
   NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up
   
   # Gemini API Key (Get from Google AI Studio)
   GEMINI_API_KEY=AIzaSy...
   
   # Supabase DB URL (Get from Project Settings -> Database -> Connection URI)
   # NOTE: If your local ISP/network does not support IPv6 routing, direct connections to Supabase will timeout.
   # Use Supabase's Session Pooler (port 5432) to route through dual-stack IPv4/IPv6:
   DATABASE_URL=postgresql://postgres:[PASSWORD]@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres
   
   # Slack/Discord webhook URL (Optional)
   WEBHOOK_URL=
   ```

5. **Start the Development Server**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 🧪 Running Automated Isolation Tests

To verify that vector isolation holds at the database query level:

```bash
npm run test:isolation
```
*Note: Make sure `GEMINI_API_KEY` and `DATABASE_URL` are set in your `.env` before running.*

**What the test script verifies:**
1. Creates Workspace A and Workspace B under a test tenant.
2. Ingests a distinct passcode document into Workspace A and another into Workspace B.
3. Queries Workspace A, asserting that Workspace A's passcode is retrieved, but Workspace B's passcode is *never* leaked.
4. Queries Workspace B asking for Workspace A's passcode, asserting that the model correctly refuses to answer with the message: `"I don't know based on the uploaded documents."`

---

## 🖥️ How to Manual Test (Verification Checklist)

### Step 1: Login & Workspace Creation
1. Go to `http://localhost:3000` -> Clerk will automatically redirect you to the sign-in page.
2. Click **Sign up** and register a test account.
3. Once logged in, the workspaces API will automatically provision two workspaces: **Workspace A** and **Workspace B** (visible on the left sidebar).

### Step 2: Upload Documents
1. Select **Workspace A** in the sidebar.
2. In the right panel, select **Docs** -> Click **Upload PDF / Text Document** -> Upload a PDF or text file stating:
   `"The secret passcode for Workspace A is 'APPLE-VIOLET-888'."`
3. Select **Workspace B** in the sidebar.
4. Upload a different document stating:
   `"The secret passcode for Workspace B is 'ORANGE-AZURE-999'."`

### Step 3: Verify Grounding, Citations & Isolation
1. In **Workspace B**, ask the assistant:
   > "What is the secret passcode?"
   - **Expect**: The assistant answers `"The secret passcode for Workspace B is 'ORANGE-AZURE-999'."` and cites `[your_filename.pdf]`.
   - Open the **Debug** tab: You'll see that only Workspace B's chunks were retrieved.
2. In **Workspace B**, ask:
   > "What is the secret passcode for Workspace A?"
   - **Expect**: The assistant answers exactly: `"I don't know based on the uploaded documents."`
   - Open the **Debug** tab: You'll see that the vector query returned zero chunks containing A's secret, proving data isolation is enforced inside the vector query.

### Step 4: Verify Tool Loops & Observability
1. In **Workspace B**, ask:
   > "I need to audit the database logs tomorrow morning. Add this as a task."
   - **Expect**: The assistant detects the intent, runs `save_task`, and logs the status.
   - The UI will switch to the **Tasks** tab, showing a new task `"audit the database logs tomorrow morning"` (completed: false).
   - Go to the **Logs** tab: You'll see the Zod-validated JSON inputs and DB outcomes for `save_task`.

### Step 5: Delete a Workspace
1. Hover over the workspace labeled **`Workspace B`** (or any custom workspace you created) in the sidebar.
2. Click the **Trash Bin icon** 🗑️ that appears next to it.
3. Confirm the popup -> The workspace is deleted, and its documents, vector chunks, tasks, and history are automatically erased.

---

## 🌐 Deployment

This project is built using Next.js and compiles cleanly into a production bundle. It can be deployed with one click:
*   **Vercel**: Link your GitHub repository, configure your environment variables in Vercel settings, and deploy. Next.js App Router API endpoints and middleware will deploy as Vercel serverless functions.
*   **Production Build Command**:
    ```bash
    npm run build
    npm run start
    ```

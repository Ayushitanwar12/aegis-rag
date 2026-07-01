# Aegis RAG: Multi-Tenant Grounded AI Assistant

Aegis RAG is a full-stack, multi-tenant web application featuring an AI assistant grounded in user-uploaded documents. The project enforces strict workspace-level data isolation using pgvector queries in a single, shared Supabase PostgreSQL database. The assistant can execute actions like database task creation and Discord summaries using Zod-validated tool-calling.

---

## Core Features

*   **Workspace Tenancy Isolation**: All document chunks are stored in a single table, but query-level scoping prevents cross-workspace data leakage.
*   **Grounded QA with Citation**: Answers are derived strictly from active workspace files. The assistant cites the document name and page indices (e.g. `[security.pdf, pg. 4]`) and returns a strict refusal if it cannot find the answer in the documents.
*   **Zod-Validated Tool-Calling**: Supports executing `save_task` and `send_discord_summary` in a loop, validating inputs against Zod schemas.
*   **Workspace Deletion**: You can delete custom workspaces directly from the sidebar. The database handles the cascade cleanup of all corresponding files, embeddings, and chat history.
*   **Observability Panels**:
    *   **Docs**: Upload files (live parsing status) and delete them.
    *   **Tasks**: View checklists created by the assistant (manually checkable).
    *   **Tool Logs**: Audit trails showing parameters, status, and JSON database writes.
    *   **Debug**: Diagnostics printing the retrieved chunks and similarity percentages.

---

## Tech Stack

*   **Framework**: Next.js 15 (App Router, TypeScript)
*   **Authentication**: Clerk (`@clerk/nextjs`)
*   **Database**: Supabase PostgreSQL with `pgvector`
*   **Text Extraction**: `pdf-parse` (lazy-loaded inside the server route)
*   **AI Engine**: Google Gemini SDK (`gemini-2.5-flash` for Chat/Tools, `gemini-embedding-001` for vector embedding)
*   **Validation**: Zod

---

## Local Setup

### Prerequisites
*   Node.js (v18 or higher)
*   Google Gemini API Key (from Google AI Studio)
*   Supabase account
*   Clerk account

### Steps

1.  **Clone the project and install dependencies**:
    ```bash
    cd Assignment_ayushi
    npm install
    ```

2.  **Configure the database**:
    *   Open `migration.sql` in your project folder.
    *   Copy its contents.
    *   Go to your Supabase Project -> **SQL Editor** -> **New Query**.
    *   Paste the SQL code and run it to set up the tables, vector columns, indexes, and delete cascading.

3.  **Environment Variables**:
    Create a `.env` file in the root directory:
    ```bash
    cp .env.example .env
    ```
    Open `.env` and fill out your keys:
    ```env
    PORT=3000
    
    # Clerk
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
    CLERK_SECRET_KEY=sk_test_...
    NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in
    NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up
    
    # Gemini
    GEMINI_API_KEY=AIzaSy...
    
    # Supabase Connection String
    # Note: If your network connection does not support IPv6 routing (common on local home ISPs), 
    # use Supabase's Session Pooler on port 5432 to connect via IPv4:
    DATABASE_URL=postgresql://postgres:[PASSWORD]@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres
    ```

4.  **Run the application**:
    ```bash
    npm run dev
    ```
    Open `http://localhost:3000` in your browser.

---

## Running Automated Isolation Tests

To verify that vector isolation holds at the database level, run:

```bash
npm run test:isolation
```

**What the test verifies:**
1.  Creates Workspace A and Workspace B under a test user.
2.  Ingests a distinct passcode document into Workspace A and another into Workspace B.
3.  Queries Workspace A, asserting that Workspace A's passcode is retrieved, but Workspace B's passcode is never leaked.
4.  Queries Workspace B asking for Workspace A's passcode, asserting that the model correctly refuses to answer with the grounded refusal message.

---

## Manual Testing Checklist

### 1. Workspace Isolation Test
1.  Log in (you can sign up for a new account on the page).
2.  Select **Workspace A** in the sidebar.
3.  Go to **Docs** in the right-hand panel, click upload, and upload a text file stating:
    `"The secret key for Workspace A is 'APPLE-VIOLET-888'."`
4.  Select **Workspace B** in the sidebar.
5.  Upload a different file stating:
    `"The secret key for Workspace B is 'ORANGE-AZURE-999'."`
6.  Ask the assistant in **Workspace B**:
    > "What is the secret key?"
    *   **Expect**: The assistant answers `"The secret key for Workspace B is 'ORANGE-AZURE-999'."` and cites your document name.
7.  Ask the assistant in **Workspace B**:
    > "What is the secret key for Workspace A?"
    *   **Expect**: The assistant answers: `"I don't know based on the uploaded documents."`
    *   Go to the **Debug** tab: You will see that the database query returned zero matches from Workspace A.

### 2. Tool-Calling Test
1.  In the chat, ask:
    > "Add a task to review the database logs tomorrow morning."
2.  **Expect**: The assistant executes the `save_task` tool.
3.  Click the **Tasks** tab in the right-hand panel: You will see your task added there in real-time.
4.  Click the **Logs** tab: You will see the tool execution logs and JSON arguments.

---

## 🌐 Deployment

This project is built using Next.js and compiles cleanly into a production bundle. It is deployed live:
*   **Live Production URL**: [https://aegis-rag-livid.vercel.app](https://aegis-rag-livid.vercel.app)
*   **Platform**: Vercel (linked directly to the GitHub repository for automatic builds on push).


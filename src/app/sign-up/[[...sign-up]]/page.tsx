import { SignUp } from "@clerk/nextjs";

export default function Page() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0B0F19] p-4">
      <SignUp 
        appearance={{
          variables: {
            colorPrimary: '#8B5CF6'
          }
        }} 
      />
    </div>
  );
}

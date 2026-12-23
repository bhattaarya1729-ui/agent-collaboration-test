import { ButtonLink, Logo } from "@/components/ui";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col items-start justify-center px-4">
      <Logo />
      <h1 className="mt-8 text-3xl font-bold tracking-tight">Not found</h1>
      <p className="mt-2 text-ink-soft">
        That store or product does not exist, or it has not been published yet.
      </p>
      <div className="mt-6"><ButtonLink href="/">Go home</ButtonLink></div>
    </main>
  );
}

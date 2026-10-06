import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/brand-logo";

const signup = { mode: "signup" } as any;

// Public marketing header and footer, shared by the homepage and the blog.
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
        <Link to="/" aria-label="Convo home"><Logo size={26} /></Link>
        <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
          <a href="/#how" className="hover:text-foreground">How it works</a>
          <a href="/#features" className="hover:text-foreground">Features</a>
          <a href="/#pricing" className="hover:text-foreground">Pricing</a>
          <a href="/#faq" className="hover:text-foreground">FAQ</a>
          <Link to="/blog" className="hover:text-foreground" activeProps={{ className: "text-foreground" }}>Blog</Link>
        </nav>
        <div className="flex items-center gap-2">
          <Link to="/login"><Button variant="ghost" size="sm">Sign in</Button></Link>
          <Link to="/login" search={signup}>
            <Button size="sm" className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">Start free</Button>
          </Link>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-border py-10">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-sm text-muted-foreground sm:flex-row sm:px-6">
        <div className="flex items-center gap-3">
          <Logo size={20} />
          <span>· Built in Nigeria</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link to="/blog" className="hover:text-foreground">Blog</Link>
          <span>hello@everconvo.com</span>
          <span>© {new Date().getFullYear()} Convo</span>
        </div>
      </div>
    </footer>
  );
}

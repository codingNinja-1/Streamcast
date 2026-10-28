import { Link } from "@tanstack/react-router";
import { Logo } from "@/components/brand-logo";

const signup = { mode: "signup" } as any;

// Public marketing header and footer, shared by the homepage and the blog.
export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-[#1A2133] bg-[#0A0E1A]/85 px-4 backdrop-blur-md sm:px-8">
      <div className="mx-auto flex h-[68px] max-w-[1200px] items-center justify-between gap-4">
        <Link to="/" aria-label="Convo home"><Logo size={28} /></Link>
        <nav aria-label="Main" className="hidden items-center gap-7 text-sm font-medium text-[#9AA6BC] md:flex">
          <a href="/#how" className="hover:text-[#F3F6FB]">How it works</a>
          <a href="/#features" className="hover:text-[#F3F6FB]">Features</a>
          <a href="/#pricing" className="hover:text-[#F3F6FB]">Pricing</a>
          <a href="/#faq" className="hover:text-[#F3F6FB]">FAQ</a>
          <Link to="/blog" className="hover:text-[#F3F6FB]" activeProps={{ className: "text-[#F3F6FB]" }}>Blog</Link>
        </nav>
        <div className="flex items-center gap-2">
          <Link to="/login" className="rounded-[10px] px-3.5 py-2.5 text-sm font-medium text-[#F3F6FB] hover:bg-white/5">Sign in</Link>
          <Link
            to="/login"
            search={signup}
            className="inline-flex min-h-10 items-center rounded-[10px] bg-gradient-to-br from-[#3B9BFF] to-[#22D3EE] px-4 text-sm font-bold text-[#0A0E1A] transition-opacity hover:opacity-90"
          >
            Start free
          </Link>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-[#1A2133] px-4 py-9 sm:px-8">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 text-sm text-[#9AA6BC]">
        <div className="flex items-center gap-3">
          <Logo size={20} />
          <span>· Built in Nigeria</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-[22px] gap-y-2">
          <Link to="/blog" className="hover:text-[#F3F6FB]">Blog</Link>
          <a href="mailto:hello@everconvo.com" className="hover:text-[#F3F6FB]">hello@everconvo.com</a>
          <span>© {new Date().getFullYear()} Convo</span>
        </div>
      </div>
    </footer>
  );
}

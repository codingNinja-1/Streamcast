import { useState } from "react";
import { Share2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";

export function ShareButton({
  url,
  title,
  text,
  variant = "outline",
  label = "Share",
}: {
  url: string;
  title: string;
  text?: string;
  variant?: "outline" | "default" | "secondary" | "ghost";
  label?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Link copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy link");
    }
  }

  async function nativeShare() {
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share) {
      try {
        await nav.share({ title, text: text ?? title, url });
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  async function handleClick() {
    const used = await nativeShare();
    if (!used) await copy();
  }

  const enc = encodeURIComponent;
  const shareText = text ?? title;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={variant} onClick={(e) => { e.preventDefault(); handleClick(); }}>
          {copied ? <Check className="mr-1 h-4 w-4" /> : <Share2 className="mr-1 h-4 w-4" />}
          {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onClick={copy}>Copy link</DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a target="_blank" rel="noreferrer" href={`https://twitter.com/intent/tweet?text=${enc(shareText)}&url=${enc(url)}`}>
            Share on X / Twitter
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a target="_blank" rel="noreferrer" href={`https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`}>
            Share on LinkedIn
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a target="_blank" rel="noreferrer" href={`https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`}>
            Share on Facebook
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a target="_blank" rel="noreferrer" href={`https://wa.me/?text=${enc(`${shareText} ${url}`)}`}>
            Share on WhatsApp
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={`mailto:?subject=${enc(title)}&body=${enc(`${shareText}\n\n${url}`)}`}>
            Email
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

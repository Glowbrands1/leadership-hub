import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Flag } from "lucide-react";
import { useState, forwardRef, useImperativeHandle, useRef } from "react";
import { toast } from "sonner";

export interface ParkItHandle {
  open: () => void;
}

interface Props {
  onPark: (title: string) => void;
}

export const ParkItButton = forwardRef<ParkItHandle, Props>(function ParkItButton({ onPark }, ref) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useImperativeHandle(ref, () => ({
    open: () => {
      setOpen(true);
      setTimeout(() => inputRef.current?.focus(), 40);
    },
  }));

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    onPark(t);
    setText("");
    setOpen(false);
    toast.success("Added to IDS", { description: t });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="lg"
          className="fixed bottom-6 right-6 z-50 rounded-full shadow-[var(--shadow-soft)]"
          title="Add an issue to IDS (press I)"
        >
          <Flag className="h-4 w-4" /> Add to IDS
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-80">
        <div className="flex flex-col gap-2">
          <div className="text-sm font-medium">Add a new issue</div>
          <div className="text-xs text-muted-foreground">
            Drops into IDS so you can keep the current discussion moving.
          </div>
          <Input
            ref={inputRef}
            placeholder="Short issue title…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
              if (e.key === "Escape") setOpen(false);
            }}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={submit}>Add to IDS</Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
});

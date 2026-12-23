import React, { useState } from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Textarea, toast } from "./ui";
import { useSendFeedback } from "../lib/useInvite";
import styles from "./FeedbackDialog.module.css";

export function FeedbackDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const send = useSendFeedback();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const message = text.trim();
    if (message.length < 3) return setError("Please write a few words.");
    send.mutate(
      { message },
      {
        onSuccess: () => {
          setText("");
          setError(null);
          onOpenChange(false);
          toast.success("Thank you! We read every note.");
        },
        onError: (err) => setError(err.message),
      }
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setError(null); }}>
      <DialogContent>
        <form className={styles.form} onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Help us improve FamilyTree</DialogTitle>
            <DialogDescription>What was hard, confusing or missing? Please don't include anyone's private details.</DialogDescription>
          </DialogHeader>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} maxLength={2000} aria-label="Your feedback" placeholder="For example: I couldn't find how to add my grandmother." />
          {error && <p className={styles.error}>{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={send.isPending}>{send.isPending ? "Sending…" : "Send"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}


import React from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, Spinner, buttonClass, toast } from "./ui";
import { inviteLink, inviteMessage, useMyInvite } from "../lib/useInvite";
import styles from "./InviteDialog.module.css";

export function InviteDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const mine = useMyInvite(open);
  const link = mine.data ? inviteLink(mine.data.code) : "";
  const message = link ? inviteMessage(link) : "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy. Press and hold the link to copy it.");
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title: "FamilyTree", text: message });
    } catch {
      /* the person closed the share sheet */
    }
  };
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const n = mine.data?.joinedCount ?? 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite a relative</DialogTitle>
          <DialogDescription>
            Send your link to a parent, cousin or sibling. They get their own free tree, and your tree stays private to you.
          </DialogDescription>
        </DialogHeader>
        {mine.isPending ? (
          <Spinner />
        ) : mine.isError ? (
          <p className={styles.error}>{mine.error.message}</p>
        ) : (
          <div className={styles.body}>
            <div className={styles.linkRow}>
              <Input value={link} readOnly aria-label="Your invite link" onFocus={(e) => e.currentTarget.select()} />
              <Button variant="outline" onClick={copy}>Copy</Button>
            </div>
            <div className={styles.actions}>
              <a className={buttonClass()} href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>
              {canShare && <Button variant="outline" onClick={share}>Share another way</Button>}
            </div>
            <p className={styles.count}>
              {n === 0 ? "Nobody has joined from your link yet." : n === 1 ? "1 relative has joined from your link." : `${n} relatives have joined from your link.`}
            </p>
            {mine.data?.owner && (
              <p className={styles.owner}>
                Across the app: {mine.data.owner.referrals} joined from invite links, {mine.data.owner.feedback} feedback notes.
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}


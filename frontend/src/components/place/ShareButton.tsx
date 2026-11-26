"use client";

import { useState } from "react";
import { ACTIONS } from "@/lib/copy";
import { ShareIcon } from "../icons";
import styles from "./place.module.css";

/** Uses the phone's share sheet when there is one, else copies the link. */
export function ShareButton({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false);

  async function share() {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ url, title });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("Copy this link", url);
    }
  }

  return (
    <span className={styles.shareWrap}>
      <button type="button" className={styles.action} onClick={share}>
        <ShareIcon />
        {ACTIONS.share}
      </button>
      <span aria-live="polite" className={copied ? styles.toast : "visually-hidden"}>
        {copied ? ACTIONS.copied : ""}
      </span>
    </span>
  );
}

"use client";

import { useState } from "react";
import { ABOUT, mapsAppLine } from "@/lib/copy";
import { forgetRememberedMapsApp, useRememberedMapsApp } from "../actions/maps-app-store";
import styles from "./about.module.css";

/** Clears the maps app an iPhone picked for Directions, so the choice shows again. */
export function ForgetMapsApp() {
  const app = useRememberedMapsApp();
  const [forgot, setForgot] = useState(false);
  const line = app ? mapsAppLine(app) : forgot ? ABOUT.device.forgotten : ABOUT.device.none;

  return (
    <div className={styles.device}>
      <p role="status">{line}</p>
      {app && (
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            forgetRememberedMapsApp();
            setForgot(true);
          }}
        >
          {ABOUT.device.forget}
        </button>
      )}
    </div>
  );
}

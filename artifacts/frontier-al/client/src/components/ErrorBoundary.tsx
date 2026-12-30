import { Component, type ErrorInfo, type ReactNode } from "react";
import { isMissingPart } from "@/lib/missingPart";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Optional custom fallback; defaults to the dark sci-fi panel below. */
  fallback?: ReactNode;
}

/**
 * The browser cannot give the game a WebGL context: acceleration is off or blocked, the driver is too
 * old, or the browser has no WebGL. Reloading cannot fix that, so the fallback says what will
 * (gameplay audit C2, 2026-12-25). A lost context is different and a reload can recover it.
 */
export function isWebGLUnavailable(message: string | null): boolean {
  if (!message || !/webgl/i.test(message)) return false;
  return /(creat|not supported|could not|unavailable|disabled)/i.test(message);
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string | null;
}

/**
 * Catches render-phase errors in its subtree and shows a recoverable fallback
 * instead of letting the throw unmount the whole React root (which previously
 * blanked the game to a black screen — e.g. the BattleWatchModal hooks crash).
 *
 * Shows the actual error message in the fallback UI (not just "Something went
 * wrong") — on mobile, `console.error` is invisible without DevTools, so a
 * silent generic fallback leaves a crash just as undiagnosable as a blank
 * white screen. `error.message` alone (no stack) keeps this readable and
 * avoids dumping internal file paths to end users.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || "Unknown error" };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[ErrorBoundary] caught render error:", error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    const noWebGL = isWebGLUnavailable(this.state.message);
    const missing = isMissingPart(this.state.message);

    return (
      <div
        role="alert"
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          minHeight: 240,
          padding: "32px 24px",
          textAlign: "center",
          background: "#0a0a0f",
          color: "rgba(255,255,255,0.7)",
          fontFamily: "'Courier New', 'SF Mono', monospace",
        }}
      >
        <div style={{ fontSize: 15, letterSpacing: "0.08em" }}>
          {noWebGL ? "Your browser cannot show the 3D map" : missing ? "This page could not be loaded" : "Something went wrong"}
        </div>
        {noWebGL && (
          <div style={{ maxWidth: 480, fontSize: 13, lineHeight: 1.7, color: "rgba(255,255,255,0.8)" }}>
            FRONTIER needs WebGL. Turn on hardware acceleration in your browser settings (in Chrome:
            Settings, System, &quot;Use graphics acceleration when available&quot;), then restart the browser.
            If it is already on, update your graphics driver or try another browser.
          </div>
        )}
        {missing && (
          <div style={{ maxWidth: 480, fontSize: 13, lineHeight: 1.7, color: "rgba(255,255,255,0.8)" }}>
            The connection dropped, or the game is being updated. Nothing in your game has changed. Wait a moment, then reload.
          </div>
        )}
        {this.state.message && !missing && (
          <div
            style={{
              maxWidth: 480,
              fontSize: 12,
              lineHeight: 1.6,
              color: "rgba(255,140,140,0.85)",
              wordBreak: "break-word",
              whiteSpace: "pre-wrap",
            }}
          >
            {this.state.message}
          </div>
        )}
        <button
          onClick={this.handleReload}
          style={{
            background: "rgba(60,100,255,0.18)",
            border: "1px solid rgba(100,160,255,0.45)",
            borderRadius: 8,
            padding: "10px 22px",
            color: "rgba(180,220,255,0.95)",
            fontSize: 12,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            cursor: "pointer",
            fontWeight: 700,
            fontFamily: "inherit",
          }}
        >
          Reload
        </button>
      </div>
    );
  }
}

export default ErrorBoundary;

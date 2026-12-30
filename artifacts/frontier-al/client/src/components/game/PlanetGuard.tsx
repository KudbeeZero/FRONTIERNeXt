/**
 * Keeps the game standing when one of the planet's pictures cannot be fetched, as when the connection drops while it
 * loads: the panels and the raid alert stay, and the planet is tried again. Any other error goes on to the page.
 */
import { Component, type ReactNode } from "react";
import { useLoader } from "@react-three/fiber";
import * as THREE from "three";
import { planetPictureFailed } from "@/lib/globe/graphics";

const RETRY_MS = 5_000;
/** What the loader says when a file does not arrive. */
const missingFile = (error: Error) => /^Could not load (\S+?):/.exec(error.message)?.[1] ?? null;

export class PlanetGuard extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  private timer: ReturnType<typeof setTimeout> | undefined;

  static getDerivedStateFromError(error: Error) { return { error }; }

  // The first load can fail before anything was ever shown, so mounting schedules a retry too.
  componentDidMount() { window.addEventListener("online", this.retry); this.schedule(); }
  componentDidUpdate() { this.schedule(); }
  private schedule() {
    clearTimeout(this.timer);
    if (this.state.error) this.timer = setTimeout(this.retry, RETRY_MS);
  }
  componentWillUnmount() { clearTimeout(this.timer); window.removeEventListener("online", this.retry); }

  retry = () => {
    const url = this.state.error && missingFile(this.state.error);
    if (!url) return;
    // The loader remembers a failure as firmly as a success.
    useLoader.clear(THREE.TextureLoader, url);
    planetPictureFailed(url);
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (!missingFile(error)) throw error;
    return (
      <div className="absolute inset-0 grid place-items-center text-sm text-muted-foreground" role="status" data-testid="planet-unavailable">
        The planet did not finish loading. Trying again…
      </div>
    );
  }
}

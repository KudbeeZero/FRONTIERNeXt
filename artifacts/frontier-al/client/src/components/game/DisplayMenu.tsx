/** Theme and interface size, in one menu. */
import { ALargeSmall, Check, Moon, Sun, Volume2, Wrench } from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useNetworkName } from "@/hooks/useNetworkName";
import { setDevMode, useDevMode } from "@/lib/devMode";
import { SOUND_SETTINGS_EVENT } from "./SoundSettings";
import { UI_SCALES, setUiScale, useUiScale, type UiScaleChoice } from "@/lib/uiScale";

const percent = (n: number) => `${Math.round(n * 100)}%`;

export function DisplayMenu() {
  const { theme, toggleTheme } = useTheme();
  const { choice, scale } = useUiScale();
  const devMode = useDevMode();
  const local = useNetworkName().toLowerCase() === "localnet";
  const options: UiScaleChoice[] = ["auto", ...UI_SCALES];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="hidden sm:flex" aria-label="Text size and theme" title="Text size and theme" data-testid="button-display">
          <ALargeSmall className="h-5 w-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="z-[70]">
        <DropdownMenuLabel>Interface size</DropdownMenuLabel>
        {options.map((o) => (
          <DropdownMenuItem key={o} onSelect={() => setUiScale(o)} data-testid={`ui-scale-${o}`} aria-current={choice === o ? "true" : undefined}>
            <Check className={choice === o ? "h-4 w-4" : "h-4 w-4 opacity-0"} aria-hidden />
            {o === "auto" ? "Automatic" : percent(o)}
          </DropdownMenuItem>
        ))}
        {choice !== "auto" && scale < choice && (
          <p className="max-w-[13rem] px-2 py-1 text-xs text-muted-foreground" data-testid="ui-scale-limited">This window has room for {percent(scale)}. A larger window shows the full {percent(choice)}.</p>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={toggleTheme} data-testid="button-theme-toggle">
          {theme === "dark" ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
          {theme === "dark" ? "Light theme" : "Dark theme"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setTimeout(() => window.dispatchEvent(new Event(SOUND_SETTINGS_EVENT)), 0)} data-testid="menu-sound">
          <Volume2 className="h-4 w-4" aria-hidden />
          Sound settings
        </DropdownMenuItem>
        {local && (
          <DropdownMenuItem onSelect={() => setDevMode(!devMode)} data-testid="button-developer-tools">
            <Wrench className="h-4 w-4" aria-hidden />
            {devMode ? "Hide developer tools" : "Show developer tools"}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

import { useInPlace } from "./destination/inPlace";
import { useNetworkName } from "@/hooks/useNetworkName";
import { fetchEconomics } from "@/lib/fetchEconomics";
import { fmtSupply as fmt } from "@/lib/fmtSupply";
import { useQuery } from "@tanstack/react-query";
import {
  TrendingUp,
  Coins,
  BarChart3,
  ExternalLink,
  RefreshCw,
  Lock,
  CircleDollarSign,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useBlockchainActions } from "@/hooks/useBlockchainActions";
import { useWallet } from "@/hooks/useWallet";

interface TestingPrices {
  mode: string;
  landEmissionRatePerDay: number;
  landPurchaseAlgo: Record<string, number>;
  commanderMintAscend: Record<string, number>;
  commanderAlgoNetworkFeeOnly: number;
  primaryCurrency: string;
  unavoidableAlgoCost: string;
  note: string;
}

interface EconomicsData {
  asaId: number | null;
  adminAddress: string;
  totalSupply: number;
  circulating: number;
  treasury: number;
  totalBurned: number;
  inGameCirculating: number;
  network: string;
  unitName: string;
  assetName: string;
  decimals: number;
  economyMode: "testing" | "production";
  emissionRatePerDay: number;
  emissionRateTest: number;
  emissionRateProd: number;
  ownedParcelCount: number;
  currentDailyBaseEmission: number;
  projectedEmissions: Record<string, number>;
  testingPrices?: TestingPrices;
}

function pct(part: number | undefined | null, total: number | undefined | null): string {
  if (!part || !total) return "0.0%";
  return ((part / total) * 100).toFixed(1) + "%";
}

interface StatCardProps {
  icon: React.ElementType;
  label: string;
  value: string;
  sub?: string;
  accent?: "primary" | "destructive" | "yellow" | "green";
  className?: string;
}

function StatCard({ icon: Icon, label, value, sub, accent = "primary", className }: StatCardProps) {
  const accentClass =
    accent === "destructive" ? "text-destructive" :
    accent === "yellow" ? "text-yellow-400" :
    accent === "green" ? "text-emerald-400" :
    "text-primary";

  return (
    <div className={cn("bg-card/60 border border-border/50 rounded-lg p-3 flex items-start gap-3", className)}>
      <div className={cn("mt-0.5 shrink-0", accentClass)}>
        <Icon className="w-4 h-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] text-muted-foreground uppercase tracking-wide font-display">{label}</p>
        <p className={cn("font-mono font-bold text-base leading-tight", accentClass)}>{value}</p>
        {sub && <p className="text-[10px] text-muted-foreground mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

interface DistributionBarProps {
  label: string;
  value: number;
  total: number;
  color: string;
}

function DistributionBar({ label, value, total, color }: DistributionBarProps) {
  const width = total > 0 ? Math.max(2, (value / total) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex justify-between items-center">
        <span className="text-[11px] text-muted-foreground font-display uppercase tracking-wide">{label}</span>
        <span className="text-[11px] font-mono text-foreground">{fmt(value)} <span className="text-muted-foreground">({pct(value, total)})</span></span>
      </div>
      <div className="h-1.5 rounded-full bg-muted/40 overflow-hidden">
        <div className={cn("h-full rounded-full transition-all", color)} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

interface EconomicsPanelProps {
  className?: string;
}

export function EconomicsPanel({ className }: EconomicsPanelProps) {
  const inPlace = useInPlace();
  const networkLabel = useNetworkName();
  const { data, isLoading, error, refetch, isFetching } = useQuery<EconomicsData>({
    queryKey: ["/api/economics"],
    queryFn: fetchEconomics,
    refetchInterval: 30_000,
  });

  const { isConnected } = useWallet();
  const { signOptInToAscend, isOptedInToAscend, isPending, isSigningBusy } = useBlockchainActions();

  const algoExplorerUrl = data?.asaId
    ? `https://testnet.explorer.perawallet.app/asset/${data.asaId}/`
    : null;

  const vestigeUrl = data?.asaId
    ? `https://vestige.fi/asset/${data.asaId}`
    : null;

  const tinyman = data?.asaId
    ? `https://testnet.tinyman.org/#/swap?asset_in=0&asset_out=${data.asaId}`
    : null;

  return (
    <div className={cn("flex flex-col h-full", className)} data-testid="economics-panel">
      <div className={cn("p-4 border-b border-border flex items-center gap-2 shrink-0", inPlace && "[&>h2]:hidden [&>svg]:hidden py-2")}>
        <BarChart3 className="w-5 h-5 text-primary" />
        <h2 className="font-display text-lg font-bold uppercase tracking-wide">Token Economics</h2>
        <Badge variant="secondary" className="ml-auto text-[10px] font-mono">ASCEND</Badge>
        <Button
          variant="ghost"
          size="icon"
          className="w-7 h-7 shrink-0"
          onClick={() => refetch()}
          disabled={isFetching}
          data-testid="button-refresh-economics"
        >
          <RefreshCw className={cn("w-3.5 h-3.5", isFetching && "animate-spin")} />
        </Button>
      </div>

      <ScrollArea className="flex-1">
        <div className={cn("p-4", inPlace && data ? "gap-5 md:[column-count:2] [&>div]:mb-5 [&>div]:break-inside-avoid" : "space-y-5")}>
          {isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full" />
              ))}
            </div>
          ) : error || !data ? (
            <div className="text-center py-12 text-muted-foreground">
              <BarChart3 className="w-10 h-10 mx-auto mb-3 opacity-30" />
              <p className="text-sm">Failed to load economics data</p>
            </div>
          ) : (
            <>
              <div>
                <p className="text-[10px] font-display uppercase tracking-widest text-muted-foreground mb-2">Token Info</p>
                <div className="bg-card/60 border border-border/50 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Asset Name</span>
                    <span className="font-mono text-xs font-bold text-primary">{data.assetName} ({data.unitName})</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Network</span>
                    <Badge variant="outline" className="text-[10px]">{data.network}</Badge>
                  </div>
                  {data.asaId ? (
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">ASA ID</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs text-foreground">#{data.asaId}</span>
                        {algoExplorerUrl && (
                          <a
                            href={algoExplorerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:opacity-80"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">ASA ID</span>
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">Pending</Badge>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Decimals</span>
                    <span className="font-mono text-xs text-foreground">{data.decimals}</span>
                  </div>
                </div>
              </div>

              {isConnected && data?.asaId && (
                <div>
                  <p className="text-[10px] font-display uppercase tracking-widest text-muted-foreground mb-2">Wallet Opt-In</p>
                  <div className="bg-card/60 border border-border/50 rounded-lg p-3 space-y-2.5">
                    {isOptedInToAscend === true ? (
                      <div className="flex items-center gap-2 text-emerald-400">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <div>
                          <p className="text-xs font-bold font-display uppercase tracking-wide">Opted In</p>
                          <p className="text-[10px] text-muted-foreground">Your wallet can receive ASCEND tokens</p>
                        </div>
                      </div>
                    ) : isOptedInToAscend === false ? (
                      <div className="space-y-2">
                        <div className="flex items-center gap-2 text-yellow-400">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <div>
                            <p className="text-xs font-bold font-display uppercase tracking-wide">Opt-In Required</p>
                            <p className="text-[10px] text-muted-foreground">You must opt in to receive ASCEND on-chain</p>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          className="w-full h-auto whitespace-normal py-2 gap-2 font-display uppercase tracking-wide text-xs"
                          disabled={isPending || isSigningBusy}
                          onClick={signOptInToAscend}
                          data-testid="button-opt-in-ascend"
                        >
                          {isPending || isSigningBusy ? "Signing…" : `Opt-In to ASCEND (ASA #${data.asaId})`}
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <p className="text-[10px]">Checking opt-in status…</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div>
                <p className="text-[10px] font-display uppercase tracking-widest text-muted-foreground mb-2">
                  Land Emission Rate
                  {data.economyMode === "testing" && (
                    <Badge variant="secondary" className="ml-2 text-[9px] font-mono bg-yellow-500/20 text-yellow-300 border-yellow-500/40">
                      TESTING MODE
                    </Badge>
                  )}
                </p>
                <div className="bg-card/60 border border-border/50 rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Active Rate</span>
                    <span className="font-mono text-xs font-bold text-yellow-400">
                      {data.emissionRatePerDay} ASCEND / day
                    </span>
                  </div>
                  {data.economyMode === "testing" && (
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Production Rate</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {data.emissionRateProd} ASCEND / day (future)
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Owned Parcels</span>
                    <span className="font-mono text-xs text-foreground">{data.ownedParcelCount}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Daily Base Demand</span>
                    <span className="font-mono text-xs text-emerald-400">{fmt(data.currentDailyBaseEmission)} ASCEND</span>
                  </div>
                  {data.economyMode === "testing" && (
                    <p className="text-[10px] text-yellow-400/80 leading-relaxed pt-0.5 border-t border-border/30 mt-1">
                      Testing rate active — 50 ASCEND/day per parcel. Will be reduced for live launch.
                    </p>
                  )}
                </div>
              </div>

              {data.testingPrices && (
                <div>
                  <p className="text-[10px] font-display uppercase tracking-widest text-muted-foreground mb-2">
                    Testing Economy Prices
                    {data.economyMode === "testing" && (
                      <Badge variant="secondary" className="ml-2 text-[9px] font-mono bg-emerald-500/20 text-emerald-300 border-emerald-500/40">
                        ACTIVE
                      </Badge>
                    )}
                  </p>
                  <div className="bg-card/60 border border-border/50 rounded-lg p-3 space-y-2">
                    <p className="text-[10px] text-emerald-400/80 leading-relaxed pb-1 border-b border-border/30">
                      Primary currency: <span className="font-bold font-mono">ASCEND</span> — ALGO is used only for unavoidable network fees.
                    </p>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Commander — Sentinel</span>
                      <span className="font-mono text-xs font-bold text-emerald-400">{data.testingPrices.commanderMintAscend.sentinel} ASCEND</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Commander — Phantom</span>
                      <span className="font-mono text-xs font-bold text-emerald-400">{data.testingPrices.commanderMintAscend.phantom} ASCEND</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Commander — Reaper</span>
                      <span className="font-mono text-xs font-bold text-emerald-400">{data.testingPrices.commanderMintAscend.reaper} ASCEND</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-border/30 pt-1 mt-1">
                      <span className="text-xs text-muted-foreground">Land Purchase (all biomes)</span>
                      <span className="font-mono text-xs text-yellow-400">0.1 ALGO (min)</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Commander NFT fee</span>
                      <span className="font-mono text-xs text-muted-foreground">~{data.testingPrices.commanderAlgoNetworkFeeOnly} ALGO (network only)</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground/70 leading-relaxed pt-1 border-t border-border/30">
                      {data.testingPrices.note}
                    </p>
                  </div>
                </div>
              )}

              <div>
                <p className="text-[10px] font-display uppercase tracking-widest text-muted-foreground mb-2">On-Chain Supply</p>
                <div className="grid grid-cols-2 gap-2">
                  <StatCard
                    icon={Coins}
                    label="Total Supply"
                    value={fmt(data.totalSupply)}
                    sub="Hard cap — 1 Billion"
                    accent="primary"
                  />
                  <StatCard
                    icon={TrendingUp}
                    label="In Circulation"
                    value={fmt(data.inGameCirculating)}
                    sub={pct(data.inGameCirculating, data.totalSupply) + " of supply"}
                    accent="green"
                  />
                  <StatCard
                    icon={Lock}
                    label="Treasury"
                    value={fmt(data.treasury)}
                    sub="Admin reserve balance"
                    accent="yellow"
                  />
                  <StatCard
                    icon={CircleDollarSign}
                    label="Burned"
                    value={fmt(data.totalBurned)}
                    sub="Tokens spent in-game"
                    accent="destructive"
                  />
                </div>
              </div>

              <div>
                <p className="text-[10px] font-display uppercase tracking-widest text-muted-foreground mb-2">Token Distribution</p>
                <div className="bg-card/60 border border-border/50 rounded-lg p-3">
                  {/* Recharts Pie Chart */}
                  <div className="w-full" style={{ height: 200 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={[
                            { name: "In Circulation", value: Math.round(data.inGameCirculating), fill: "#10b981" },
                            { name: "Burned", value: Math.round(data.totalBurned), fill: "#ef4444" },
                            { name: "Treasury", value: Math.round(data.treasury), fill: "#eab308" },
                            { name: "Unallocated", value: Math.max(0, Math.round(data.totalSupply - data.inGameCirculating - data.totalBurned - data.treasury)), fill: "#374151" },
                          ]}
                          cx="50%"
                          cy="50%"
                          innerRadius={50}
                          outerRadius={80}
                          paddingAngle={2}
                          dataKey="value"
                        >
                          {[
                            "#10b981", "#ef4444", "#eab308", "#374151"
                          ].map((color, i) => (
                            <Cell key={i} fill={color} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value: number) => [fmt(value), ""]}
                          contentStyle={{ backgroundColor: "#0a0b14", border: "1px solid #1f2937", borderRadius: "6px", fontSize: "12px" }}
                          labelStyle={{ color: "#9ca3af" }}
                        />
                        <Legend
                          iconSize={8}
                          formatter={(value) => <span style={{ fontSize: "12px", color: "#9ca3af", fontFamily: "monospace" }}>{value}</span>}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="space-y-2 mt-2">
                    <DistributionBar label="In Circulation" value={data.inGameCirculating} total={data.totalSupply} color="bg-emerald-500" />
                    <DistributionBar label="Burned" value={data.totalBurned} total={data.totalSupply} color="bg-red-500" />
                    <DistributionBar label="Treasury Reserve" value={data.treasury} total={data.totalSupply} color="bg-yellow-500" />
                  </div>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-display uppercase tracking-widest text-muted-foreground mb-2">Where to Buy</p>
                <div className="bg-card/60 border border-border/50 rounded-lg p-3 space-y-2.5">
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    ASCEND is an Algorand Standard Asset (ASA). You can swap or provide liquidity on Algorand DEXs below. Make sure your wallet is opted in before trading.
                  </p>

                  <div className="flex flex-col gap-2">
                    {tinyman ? (
                      <a
                        href={tinyman}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between bg-primary/10 hover:bg-primary/20 border border-primary/30 rounded-md px-3 py-2 transition-colors"
                      >
                        <div>
                          <p className="font-display text-xs font-bold uppercase tracking-wide text-primary">Tinyman DEX</p>
                          <p className="text-[10px] text-muted-foreground">Swap ALGO → ASCEND</p>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-primary shrink-0" />
                      </a>
                    ) : null}

                    {vestigeUrl ? (
                      <a
                        href={vestigeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between bg-muted/30 hover:bg-muted/50 border border-border/50 rounded-md px-3 py-2 transition-colors"
                      >
                        <div>
                          <p className="font-display text-xs font-bold uppercase tracking-wide">Vestige.fi</p>
                          <p className="text-[10px] text-muted-foreground">Analytics & DEX aggregator</p>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      </a>
                    ) : null}

                    {algoExplorerUrl ? (
                      <a
                        href={algoExplorerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between bg-muted/30 hover:bg-muted/50 border border-border/50 rounded-md px-3 py-2 transition-colors"
                      >
                        <div>
                          <p className="font-display text-xs font-bold uppercase tracking-wide">Pera Explorer</p>
                          <p className="text-[10px] text-muted-foreground">View on-chain asset details</p>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      </a>
                    ) : null}

                    {!data.asaId && (
                      <p className="text-[11px] text-muted-foreground text-center py-2">
                        DEX links available once ASA is deployed on-chain.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-display uppercase tracking-widest text-muted-foreground mb-2">How to Earn ASCEND</p>
                <div className="bg-card/60 border border-border/50 rounded-lg p-3 space-y-2">
                  {[
                    { label: "Own Land Plots", desc: `Each parcel earns ${data.emissionRatePerDay} ASCEND/day passively` },
                    { label: "Booster Buildings", desc: "Blockchain nodes, data centres & AI labs multiply your yield" },
                    { label: "Welcome Bonus", desc: "New commanders receive 500 ASCEND on wallet connection" },
                    { label: "Claim On-Chain", desc: "Accumulated tokens sent directly to your Algorand wallet" },
                  ].map(({ label, desc }) => (
                    <div key={label} className="flex items-start gap-2">
                      <div className="w-1 h-1 rounded-full bg-primary mt-1.5 shrink-0" />
                      <div>
                        <span className="text-[11px] font-bold text-foreground font-display uppercase tracking-wide">{label}</span>
                        <span className="text-[10px] text-muted-foreground"> — {desc}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[10px] font-display uppercase tracking-widest text-muted-foreground mb-2">Token Sinks (Burns)</p>
                <div className="bg-card/60 border border-border/50 rounded-lg p-3 space-y-2">
                  {[
                    { label: "Commander Minting", desc: data.economyMode === "testing" ? `Sentinel 10 ASCEND · Phantom 25 ASCEND · Reaper 50 ASCEND (testing)` : "Tier 1–3 commanders cost 50–400 ASCEND to mint" },
                    { label: "Special Attacks", desc: "EMP, Orbital Strike & Siege Barrage burn ASCEND on use" },
                    { label: "Drone Recon", desc: "Deploying scout drones costs ASCEND" },
                    { label: "Land Upgrades", desc: "Facilities consume ASCEND tokens to build" },
                  ].map(({ label, desc }) => (
                    <div key={label} className="flex items-start gap-2">
                      <div className="w-1 h-1 rounded-full bg-destructive mt-1.5 shrink-0" />
                      <div>
                        <span className="text-[11px] font-bold text-foreground font-display uppercase tracking-wide">{label}</span>
                        <span className="text-[10px] text-muted-foreground"> — {desc}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <p className="text-[10px] text-muted-foreground/50 text-center pb-2">
                Live on-chain data · Refreshes every 30s · Algorand {networkLabel}
              </p>
            </>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

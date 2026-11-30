import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Button, IconName } from "@/components/Button";
import { Power } from "@/lib/ble/protocol";
import { Board, boardStatus } from "@/lib/ble/types";
import {
  acInConnected,
  acSourceLabel,
  batteryFlow,
  batteryIcon,
  modeLabel,
  POWER_STALE_MS,
  powerAlarms,
  powerBoard,
  socColor,
  systemStateLabel,
  timeLeft,
  useNow,
  watts,
} from "@/lib/power";
import { voltageSoc } from "@/lib/soc";
import { color, radius, space, type } from "@/lib/theme";
import { useVan } from "@/lib/VanContext";

type Direction = "left" | "right" | "up" | "down";

/** A connector between two boxes; chevrons pulse in the direction power flows. */
function Flow({ active, direction }: { active: boolean; direction: Direction }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.2, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [active, pulse]);
  const vertical = direction === "up" || direction === "down";
  return (
    <View style={vertical ? styles.flowV : styles.flowH}>
      <View style={[vertical ? styles.lineV : styles.lineH, active && styles.lineActive]} />
      {active ? (
        <Animated.View style={[styles.chevron, { opacity: pulse }]}>
          <MaterialCommunityIcons name={`chevron-${direction}`} size={18} color={color.on} />
        </Animated.View>
      ) : null}
    </View>
  );
}

function Box({
  icon,
  label,
  value,
  sub,
  tint = color.text,
  dim = false,
}: {
  icon: IconName;
  label: string;
  value: string;
  sub?: string | null;
  tint?: string;
  dim?: boolean;
}) {
  return (
    <View style={[styles.box, dim && styles.boxDim]} accessible accessibilityLabel={`${label}: ${value}${sub ? `, ${sub}` : ""}`}>
      <View style={styles.boxHead}>
        <MaterialCommunityIcons name={icon} size={18} color={tint} />
        <Text style={styles.boxLabel} numberOfLines={1}>{label}</Text>
      </View>
      <Text style={styles.boxValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {sub ? <Text style={styles.boxSub} numberOfLines={2}>{sub}</Text> : null}
    </View>
  );
}

function Battery({ p }: { p: Power }) {
  const flow = batteryFlow(p);
  const soc = voltageSoc(p.volts, p.amps);
  const tint = socColor(soc);
  const left = flow === "discharging" ? timeLeft(p.minutesLeft) : null;
  return (
    <View
      style={styles.battery}
      accessible
      accessibilityLabel={`Battery about ${soc ?? "unknown"} percent from voltage, battery BMS says ${p.soc ?? "unknown"}, ${flow}`}
    >
      <View style={styles.batteryHead}>
        <MaterialCommunityIcons name={batteryIcon(soc, flow)} size={34} color={tint} />
        <Text style={styles.batterySoc}>{soc === undefined ? "—" : `${soc}%`}</Text>
        {p.soc === undefined ? null : (
          <View style={styles.bmsSoc}>
            <MaterialCommunityIcons name="chip" size={14} color={color.textDim} />
            <Text style={styles.boxSub}>{`${p.soc.toFixed(0)}%`}</Text>
          </View>
        )}
        <View style={styles.batteryState}>
          <Text style={[styles.flowText, { color: flow === "charging" ? color.ok : color.textDim }]}>
            {flow === "charging" ? "Charging" : flow === "discharging" ? "Discharging" : "Idle"}
          </Text>
          {left ? <Text style={styles.boxSub}>{left}</Text> : null}
        </View>
      </View>
      <View style={styles.socTrack}>
        <View style={[styles.socFill, { width: `${soc ?? 0}%`, backgroundColor: tint }]} />
      </View>
      <View style={styles.batteryStats}>
        <Text style={styles.stat}>{p.volts === undefined ? "—" : `${p.volts.toFixed(2)} V`}</Text>
        <Text style={styles.stat}>{p.amps === undefined ? "—" : `${p.amps.toFixed(1)} A`}</Text>
        <Text style={styles.stat}>{watts(p.batteryWatts)}</Text>
        <Text style={styles.stat}>{p.batteryTemp === undefined ? "—" : `${p.batteryTemp} °C`}</Text>
      </View>
    </View>
  );
}

const leg2 = (total: number | undefined, l1: number | undefined) =>
  total === undefined || l1 === undefined ? undefined : total - l1;

function Stepper({ icon, onPress, disabled }: { icon: IconName; onPress: () => void; disabled: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={icon === "minus" ? "Lower" : "Raise"}
      style={({ pressed }) => [styles.step, disabled && styles.stepDisabled, pressed && styles.stepPressed]}
    >
      <MaterialCommunityIcons name={icon} size={24} color={color.text} />
    </Pressable>
  );
}

function Notice({ icon, text, tint = color.textDim }: { icon: IconName; text: string; tint?: string }) {
  return (
    <View style={styles.notice}>
      <MaterialCommunityIcons name={icon} size={20} color={tint} />
      <Text style={[type.dim, { flex: 1 }]}>{text}</Text>
    </View>
  );
}

function InputLimitCard({ board, p, editable }: { board: Board; p: Power; editable: boolean }) {
  const van = useVan();
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [reached, setReached] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [target, setTarget] = useState(0);
  const limit = board.inputLimit;
  const shown = limit?.supported && limit.amps !== undefined ? limit.amps : p.acInLimit;

  const toggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setError(null);
    setSaved(false);
    setChecking(true);
    setReached(await van.refresh(board.mac));
    setChecking(false);
  };

  useEffect(() => {
    if (open && limit?.supported) setTarget(Math.round(limit.amps ?? p.acInLimit ?? 0));
  }, [open, limit?.supported]);

  const apply = async () => {
    setBusy(true);
    setError(null);
    const failure = await van.setInputLimit(board.mac, target);
    setBusy(false);
    setError(failure);
    if (failure === null) {
      setSaved(true);
      setOpen(false);
    }
  };

  const low = limit?.supported ? Math.ceil(limit.min ?? 1) : 1;
  const high = limit?.supported ? Math.floor(limit.max ?? 100) : 100;

  const body = () => {
    if (checking) return <ActivityIndicator color={color.on} style={styles.checking} />;
    if (!reached || !limit) return <Notice icon="bluetooth-off" text="Couldn't reach the Cerbo." tint={color.warn} />;
    if (!limit.supported)
      return <Notice icon="update" text="Update the Cerbo script to change this from here." tint={color.warn} />;
    if (limit.adjustable === false)
      return <Notice icon="lock-outline" text="The MultiPlus is set to ignore remote input limits." tint={color.warn} />;
    return (
      <View style={styles.editor}>
        <Stepper icon="minus" onPress={() => setTarget((t) => Math.max(low, t - 1))} disabled={busy || target <= low} />
        <Text style={styles.limitValue}>{`${target} A`}</Text>
        <Stepper icon="plus" onPress={() => setTarget((t) => Math.min(high, t + 1))} disabled={busy || target >= high} />
        <Button
          label={busy ? "…" : "Set"}
          icon="check"
          small
          onPress={apply}
          disabled={busy || target === Math.round(shown ?? -1)}
        />
      </View>
    );
  };

  return (
    <View style={styles.card}>
      <Pressable
        onPress={editable ? toggle : undefined}
        disabled={!editable}
        accessibilityRole={editable ? "button" : undefined}
        accessibilityLabel={`Input limit ${shown ?? "unknown"} amps`}
        style={styles.limitRow}
      >
        <MaterialCommunityIcons name="speedometer" size={20} color={color.accent} />
        <Text style={[type.body, { flex: 1 }]}>Input limit</Text>
        {saved ? <MaterialCommunityIcons name="check-circle" size={18} color={color.ok} /> : null}
        <Text style={styles.limitShown}>{shown === undefined ? "—" : `${shown} A`}</Text>
        {editable ? (
          <MaterialCommunityIcons name={open ? "chevron-up" : "pencil-outline"} size={20} color={color.textDim} />
        ) : null}
      </Pressable>
      {open ? body() : null}
      {open && error ? <Notice icon="alert-circle-outline" text={error} tint={color.danger} /> : null}
    </View>
  );
}

export default function PowerScreen() {
  const van = useVan();
  const router = useRouter();
  const now = useNow();
  const board = powerBoard(van.boards);
  const p = board?.power;
  const status = board ? boardStatus(board) : "away";

  if (!board || !p) {
    const message =
      !board
        ? "No Cerbo found yet. It shows up on its own when it's in Bluetooth range."
        : status === "new"
        ? `${board.name} has no passcode yet. Add it to your van to read it.`
        : status === "locked"
        ? `${board.name} uses a different passcode.`
        : status === "away"
        ? `${board.name} is out of range.`
        : `Reading ${board.name}…`;
    return (
      <View style={[styles.screen, styles.center]}>
        <MaterialCommunityIcons name="battery-unknown" size={48} color={color.textFaint} />
        <Text style={[type.dim, styles.centerText]}>{message}</Text>
        {board && (status === "new" || status === "locked") ? (
          <Button label="Open setup" icon="cog-outline" onPress={() => router.push("/settings")} />
        ) : null}
      </View>
    );
  }

  const stale = !board.powerAt || now - board.powerAt > POWER_STALE_MS;
  const flow = batteryFlow(p);
  const acIn = acInConnected(p);
  const alarms = powerAlarms(p);
  const ago = board.powerAt ? Math.max(0, Math.round((now - board.powerAt) / 1000)) : null;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={[styles.diagram, stale && styles.stale]}>
        <View style={styles.row}>
          <Box
            icon="transmission-tower"
            label="AC input"
            value={acIn ? watts(p.acInWatts) : "—"}
            sub={acSourceLabel(p)}
            tint={acIn ? color.accent : color.textFaint}
            dim={!acIn}
          />
          <Flow active={acIn && (p.acInWatts ?? 0) > 5} direction="right" />
          <Box
            icon="sine-wave"
            label="Inverter"
            value={systemStateLabel(p)}
            sub={modeLabel(p)}
            tint={color.on}
          />
          <Flow active={(p.acOutWatts ?? 0) > 5} direction="right" />
          <Box icon="power-plug-outline" label="AC loads" value={watts(p.acOutWatts)} />
        </View>

        <View style={styles.vertical}>
          <Flow active={flow !== "idle"} direction={flow === "charging" ? "down" : "up"} />
        </View>

        <Battery p={p} />

        <View style={[styles.row, styles.bottomRow]}>
          {p.pvWatts !== undefined ? (
            <Box icon="solar-power" label="Solar" value={watts(p.pvWatts)} tint={color.on} />
          ) : null}
          <Box icon="car-battery" label="DC loads" value={watts(p.dcWatts === undefined ? undefined : Math.abs(p.dcWatts))} />
        </View>
      </View>

      {alarms.length > 0 ? (
        <View style={styles.card}>
          <Text style={type.label}>Alarms</Text>
          {alarms.map((a) => (
            <View key={`${a.source}-${a.name}`} style={styles.alarm}>
              <MaterialCommunityIcons
                name={a.level >= 2 ? "alert-octagon" : "alert"}
                size={18}
                color={a.level >= 2 ? color.danger : color.warn}
              />
              <Text style={[type.body, { flex: 1 }]}>{a.name}</Text>
              <Text style={type.dim}>{a.source}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={type.label}>Per leg</Text>
        <View style={styles.legs}>
          <Text style={[type.dim, styles.legHead]} />
          <Text style={[type.dim, styles.legCell]}>L1</Text>
          <Text style={[type.dim, styles.legCell]}>L2</Text>
        </View>
        <View style={styles.legs}>
          <Text style={[type.body, styles.legHead]}>AC loads</Text>
          <Text style={[type.body, styles.legCell]}>{watts(p.acOutL1)}</Text>
          <Text style={[type.body, styles.legCell]}>{watts(leg2(p.acOutWatts, p.acOutL1))}</Text>
        </View>
        {acIn ? (
          <View style={styles.legs}>
            <Text style={[type.body, styles.legHead]}>AC input</Text>
            <Text style={[type.body, styles.legCell]}>{watts(p.acInL1)}</Text>
            <Text style={[type.body, styles.legCell]}>{watts(leg2(p.acInWatts, p.acInL1))}</Text>
          </View>
        ) : null}
      </View>

      {p.acInLimit !== undefined || board.inputLimit ? (
        <InputLimitCard board={board} p={p} editable={status === "ready" && !stale} />
      ) : null}

      <Text style={[type.dim, styles.footer]}>
        {`${board.name}${ago === null ? "" : ` · updated ${ago < 5 ? "just now" : `${ago} s ago`}`}`}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { padding: space.lg, paddingBottom: space.xl * 2, gap: space.md },
  center: { alignItems: "center", justifyContent: "center", padding: space.xl, gap: space.md },
  centerText: { textAlign: "center" },
  diagram: { gap: 0 },
  stale: { opacity: 0.45 },
  row: { flexDirection: "row", alignItems: "stretch" },
  bottomRow: { gap: space.md, marginTop: space.md },
  vertical: { alignItems: "center" },
  box: {
    flex: 1,
    minWidth: 0,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.md,
    padding: space.sm + 2,
    gap: 2,
  },
  boxDim: { opacity: 0.6 },
  boxHead: { flexDirection: "row", alignItems: "center", gap: 4 },
  boxLabel: { color: color.textDim, fontSize: 11, fontWeight: "600", flexShrink: 1 },
  boxValue: { color: color.text, fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"] },
  boxSub: { color: color.textDim, fontSize: 11 },
  flowH: { width: 18, alignItems: "center", justifyContent: "center" },
  flowV: { height: 30, width: 30, alignItems: "center", justifyContent: "center" },
  lineH: { position: "absolute", left: 0, right: 0, height: 2, backgroundColor: color.border },
  lineV: { position: "absolute", top: 0, bottom: 0, width: 2, backgroundColor: color.border },
  lineActive: { backgroundColor: color.on, opacity: 0.4 },
  chevron: { backgroundColor: color.bg, borderRadius: radius.pill },
  battery: {
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
  },
  batteryHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  batterySoc: { color: color.text, fontSize: 32, fontWeight: "700", fontVariant: ["tabular-nums"] },
  batteryState: { marginLeft: "auto", alignItems: "flex-end" },
  bmsSoc: { flexDirection: "row", alignItems: "center", gap: 2, alignSelf: "flex-end", marginBottom: 6 },
  flowText: { fontSize: 14, fontWeight: "600" },
  socTrack: { height: 8, borderRadius: radius.pill, backgroundColor: color.surfaceRaised, overflow: "hidden" },
  socFill: { height: "100%", borderRadius: radius.pill },
  batteryStats: { flexDirection: "row", justifyContent: "space-between" },
  stat: { color: color.text, fontSize: 15, fontVariant: ["tabular-nums"] },
  card: {
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.sm,
  },
  alarm: { flexDirection: "row", alignItems: "center", gap: space.sm },
  legs: { flexDirection: "row", alignItems: "center" },
  legHead: { flex: 1 },
  legCell: { width: 80, textAlign: "right", fontVariant: ["tabular-nums"] },
  footer: { textAlign: "center" },
  limitRow: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 32 },
  limitShown: { color: color.text, fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"] },
  checking: { paddingVertical: space.sm },
  notice: { flexDirection: "row", alignItems: "center", gap: space.sm },
  editor: { flexDirection: "row", alignItems: "center", gap: space.md, justifyContent: "center" },
  limitValue: { color: color.text, fontSize: 24, fontWeight: "700", fontVariant: ["tabular-nums"], minWidth: 70, textAlign: "center" },
  step: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.surfaceRaised,
    borderWidth: 1,
    borderColor: color.border,
  },
  stepDisabled: { opacity: 0.35 },
  stepPressed: { opacity: 0.7 },
});

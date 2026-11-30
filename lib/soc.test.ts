import { voltageSoc } from "./soc";

describe("voltageSoc", () => {
  it("reads the resting pack in 5% steps", () => {
    expect(voltageSoc(53.16, -0.75)).toBe(80);
    expect(voltageSoc(54.4, 0)).toBe(100);
    expect(voltageSoc(52.0, 0)).toBe(40);
  });

  it("puts 48 V near empty", () => {
    expect(voltageSoc(48.0, 0)).toBe(5);
    expect(voltageSoc(44, 0)).toBe(0);
  });

  it("adds back the sag under load", () => {
    expect(voltageSoc(51.0, -40)).toBeGreaterThan(voltageSoc(51.0, 0) ?? 0);
  });

  it("has no answer without a voltage", () => {
    expect(voltageSoc(undefined, 0)).toBeUndefined();
  });
});

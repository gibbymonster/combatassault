import { describe, expect, it } from "vitest";
import { MAP, SPAWNS, PICKUPS, WEAPONS, type Box } from "@/game/config";
import { blastDamage, collide, groundAt, killBanner, killXp, levelOf, rayBox, rayPlayer } from "@/game/sim";

const wall: Box = { x: 0, z: 5, w: 4, d: 2, h: 3, kind: "concrete" };

describe("progression", () => {
  it("levels up every 500 XP, starting at level 1", () => {
    expect(levelOf(0)).toBe(1);
    expect(levelOf(499)).toBe(1);
    expect(levelOf(500)).toBe(2);
    expect(levelOf(2600)).toBe(6);
  });
  it("pays 50 XP for a bot and 100 for a player, plus headshot and streak bonuses", () => {
    expect(killXp(true, false, 1)).toBe(50);
    expect(killXp(false, false, 1)).toBe(100);
    expect(killXp(true, true, 1)).toBe(75);
    expect(killXp(true, false, 3)).toBe(70);
    expect(killXp(true, false, 50)).toBe(150);
  });
  it("announces multi-kills and streak milestones", () => {
    expect(killBanner(1, 1)).toBeNull();
    expect(killBanner(2, 2)).toBe("DOUBLE KILL");
    expect(killBanner(3, 1)).toBe("KILLING SPREE");
    expect(killBanner(5, 1)).toBe("RAMPAGE");
    expect(killBanner(10, 1)).toBe("GODLIKE");
  });
});

describe("combat geometry", () => {
  it("a wall blocks a shot aimed at it and not one aimed past it", () => {
    expect(rayBox([0, 1.5, 0], [0, 0, 1], wall)).toBeCloseTo(4);
    expect(rayBox([5, 1.5, 0], [0, 0, 1], wall)).toBe(Infinity);
    expect(rayBox([0, 3.5, 0], [0, 0, 1], wall)).toBe(Infinity);
  });
  it("hits to the head count as headshots, body hits do not", () => {
    const p = { x: 0, y: 0, z: 10 };
    expect(rayPlayer([0, 1.6, 0], [0, 0, 1], p)?.head).toBe(true);
    expect(rayPlayer([0, 1.0, 0], [0, 0, 1], p)?.head).toBe(false);
    expect(rayPlayer([0, 2.5, 0], [0, 0, 1], p)).toBeNull();
    expect(rayPlayer([2, 1.0, 0], [0, 0, 1], p)).toBeNull();
  });
  it("grenades do full damage at the center and none at the edge", () => {
    expect(blastDamage(0, 6, 120)).toBe(120);
    expect(blastDamage(3, 6, 120)).toBe(60);
    expect(blastDamage(6, 6, 120)).toBe(0);
  });
});

describe("movement", () => {
  it("pushes a player out of a wall but lets them stand on top of it", () => {
    const p = { x: 0, y: 0, z: 4.2 };
    collide(p, [wall]);
    expect(p.z).toBeLessThanOrEqual(4 - 0.39);
    const onTop = { x: 0, y: 3, z: 5 };
    collide(onTop, [wall]);
    expect(onTop.z).toBe(5);
    expect(groundAt(0, 5, 3, [wall])).toBe(3);
    expect(groundAt(0, 5, 0, [wall])).toBe(0);
  });
  it("no spawn point or pickup sits inside cover", () => {
    for (const [x, z] of SPAWNS) {
      const p = { x, y: 0, z };
      collide(p, MAP);
      expect([p.x, p.z]).toEqual([x, z]);
    }
    for (const s of PICKUPS) {
      const p = { x: s.x, y: 0, z: s.z };
      collide(p, MAP);
      expect([p.x, p.z]).toEqual([s.x, s.z]);
    }
  });
  it("every weapon can kill before its magazine runs dry", () => {
    for (const w of WEAPONS) expect(w.dmg * w.pellets * w.mag).toBeGreaterThanOrEqual(100);
  });
});

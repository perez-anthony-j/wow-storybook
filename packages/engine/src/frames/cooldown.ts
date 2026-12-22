import { checkColor, checkNumber, luaTruthy, optionalNumber } from "./args.ts";
import { FRAME_TYPES, Frame } from "./frame.ts";
import { objectTypes, type ObjectTypes } from "./region.ts";

const COOLDOWN_TYPES = objectTypes(FRAME_TYPES, "Cooldown");

/**
 * A cooldown frame. It keeps the cooldown it is given and its drawing
 * settings, and draws nothing: the swipe, edge, bling and countdown numbers
 * are not shown. `GetCooldownTimes` and `GetCooldownDuration` answer in
 * milliseconds.
 */
export class Cooldown extends Frame {
  private start = 0;
  private duration = 0;
  private paused = false;
  private drawEdge = false;
  private drawSwipe = true;
  private drawBling = true;
  private hideCountdownNumbers = false;
  private reverse = false;
  private edgeScale = 1;

  protected override objectTypes(): ObjectTypes {
    return COOLDOWN_TYPES;
  }

  SetCooldown(start: unknown, duration: unknown): void {
    const usage = `Usage: ${this.label()}:SetCooldown(start, duration [, modRate])`;
    this.start = checkNumber(start, usage);
    this.duration = checkNumber(duration, usage);
  }

  SetCooldownDuration(duration: unknown): void {
    this.start = 0;
    this.duration = checkNumber(duration, `Usage: ${this.label()}:SetCooldownDuration(duration [, modRate])`);
  }

  GetCooldownTimes(): [start: number, duration: number] {
    return [this.start * 1000, this.duration * 1000];
  }

  GetCooldownDuration(): number {
    return this.duration * 1000;
  }

  Clear(): void {
    this.start = 0;
    this.duration = 0;
  }

  Pause(): void {
    this.paused = true;
  }

  Resume(): void {
    this.paused = false;
  }

  SetPaused(paused: unknown): void {
    this.paused = luaTruthy(paused);
  }

  IsPaused(): boolean {
    return this.paused;
  }

  SetDrawEdge(draw: unknown): void {
    this.drawEdge = luaTruthy(draw);
  }

  GetDrawEdge(): boolean {
    return this.drawEdge;
  }

  SetDrawSwipe(draw: unknown): void {
    this.drawSwipe = luaTruthy(draw);
  }

  GetDrawSwipe(): boolean {
    return this.drawSwipe;
  }

  SetDrawBling(draw: unknown): void {
    this.drawBling = luaTruthy(draw);
  }

  GetDrawBling(): boolean {
    return this.drawBling;
  }

  SetHideCountdownNumbers(hide: unknown): void {
    this.hideCountdownNumbers = luaTruthy(hide);
  }

  GetHideCountdownNumbers(): boolean {
    return this.hideCountdownNumbers;
  }

  SetReverse(reverse: unknown): void {
    this.reverse = luaTruthy(reverse);
  }

  GetReverse(): boolean {
    return this.reverse;
  }

  SetEdgeScale(scale: unknown): void {
    this.edgeScale = checkNumber(scale, `Usage: ${this.label()}:SetEdgeScale(scale)`);
  }

  GetEdgeScale(): number {
    return this.edgeScale;
  }

  SetSwipeColor(...args: unknown[]): void {
    checkColor(args, `Usage: ${this.label()}:SetSwipeColor(r, g, b [, a])`);
  }

  SetSwipeTexture(): void {}

  SetEdgeTexture(): void {}

  SetBlingTexture(): void {}

  SetUseCircularEdge(): void {}

  SetCountdownFont(): void {}

  SetMinimumCountdownDuration(duration: unknown): void {
    optionalNumber(duration, 0, `Usage: ${this.label()}:SetMinimumCountdownDuration(milliseconds)`);
  }
}

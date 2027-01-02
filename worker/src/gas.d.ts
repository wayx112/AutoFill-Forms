// gas.js 由 worker/build.ts 從 apps-script/*.ts 產生（不進 git），這裡只寫它交出來的功能。
import type { GoogleUser, Op, Query } from './types.ts';

export type Fail = { err: string; code: string; msg: string; detail: any };
export type Gas = {
  api(tok: string | undefined, fn: string, args: any[]): any;
  login(id: string, pw: string): any;
  firstLogin(id: string, code: string, pw: string): any;
  googleLogin(user: GoogleUser, code: string, id: string, live?: string[]): any;
  codeSalts(): string[];
  session_(tok: string): any;
  acctOf_(id: string): any;
  authorize(tok: string | undefined, fn: string): any;
  fail(e: unknown): Fail;
  argsOf(fn: string, q: Query): any[];
  isPublic(fn: string): boolean;
  callPublic(fn: string, args: any[]): any;
  formAlias_(no: string): string;
  pAlias_(no: string, cycle: string, label: string, campus: string): string;
  fillUndo(fn: string, arg: any, was: any, now: any, log: Op[]): Op[];
  oldPeriod(name: string, dir: string, cycle: string): any;
};
export function makeGas(google: Record<string, any>): Gas;

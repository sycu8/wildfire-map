import { CaseError } from "../incidents/model.ts";
export type Role="officer"|"reviewer"|"admin";
export interface Membership {email:string;province_code:string;role:Role;unit:string}
export interface Actor {email:string;memberships:Membership[]}
export function requireRole(actor: Actor, province: string, roles: Role[]) {
  const membership=actor.memberships.find(m=>m.province_code===province&&roles.includes(m.role));
  if(!membership)throw new CaseError(403,"outside_scope");return membership;
}
export function scopes(actor:Actor) {return [...new Set(actor.memberships.map(m=>m.province_code))];}

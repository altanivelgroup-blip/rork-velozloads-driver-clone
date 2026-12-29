import test from "node:test";
import assert from "node:assert/strict";
import {draftWindow,draftAt,currentArrivalWindows} from "./driverArrivalWindows.ts";
test("local date and time convert to absolute arrival windows",()=>{const draft=draftAt(new Date(2026,11,21,8,0),4);const window=draftWindow(draft);assert.equal(Date.parse(window.endIso)-Date.parse(window.startIso),14400000);assert.equal(new Date(window.startIso).getHours(),8);});
test("invalid dates and blank fields never become windows",()=>{for(const d of [{date:"",time:"08:00",hours:4},{date:"2026-02-30",time:"08:00",hours:4},{date:"2026-12-21",time:"24:00",hours:4},{date:"2026-12-21",time:"08:00",hours:0}])assert.equal(draftWindow(d),undefined);});
test("previous assignment's estimate is hidden",()=>{assert.deepEqual(currentArrivalWindows({driverId:"x",driverAcceptance:{driverId:"x",receiptId:"new"},driverArrivalWindows:{driverId:"x",receiptId:"old"}}),{});});

import { expect, it } from 'vitest'
import { withPlanningMemory } from '../gcode/planningMemory'
import { packDailyPlan, unpackDailyPlan } from './dailyPlanTransport'
import { buildDailyPlan, type DailyPlanInput } from './dailyPlan'
import { testItem, testParts } from '../test/jobFixtures'
import { newWorkspace } from './production'
import { defaultProgramSettings } from '../gcode/programSettings'
import type { Sheet } from '../models/Sheet'
const sheet: Sheet = {name:'Plan',width:1220,height:1220,spacing:10,borderSpacing:10,instances:[],gcodeSettings:{...defaultProgramSettings,safeZ:20}}
const input = (): DailyPlanInput => ({workspace:newWorkspace(sheet),baseSheet:sheet,parts:testParts.map(p=>({...p,stockMaterial:{thicknessMm:18,type:'Plywood',finish:'Natural'}})),items:[testItem],owner:'owner',shop:'test',programs:defaultProgramSettings,orders:[{id:'order',name:'#1048',createdAt:'2026-11-24',lineItems:{pageInfo:{hasNextPage:false,endCursor:null},nodes:[{id:'line',title:'Rack',sku:testItem.sku,variantTitle:null,quantity:1,currentQuantity:1,unfulfilledQuantity:1}]}}]})
it('transfers source programs without parsed words or previews and restores equivalent geometry', () => {
 const original=input();const packed=packDailyPlan(original)
 expect(packed.parts).toHaveLength(original.parts.length)
 for(const part of packed.parts){expect(part).not.toHaveProperty('parsed');expect(part).not.toHaveProperty('toolpathPreview')}
 const restored=unpackDailyPlan(structuredClone(packed))
 for(const [i,part] of restored.parts.entries()) {
  expect(part.gcode).toBe(original.parts[i].gcode)
  expect(part.parsed).toEqual(original.parts[i].parsed)
  expect(part.toolpathPreview).toEqual(original.parts[i].toolpathPreview)
  expect(part.metadata).toEqual(original.parts[i].metadata)
 }
})
it('omits unrelated loaded catalogue parts but keeps existing job parts', () => {
 const original=input();original.parts.push({...testParts[0],id:'unused',itemId:'unmatched'})
 expect(packDailyPlan(original).parts.map(p=>p.id)).not.toContain('unused')
 original.baseSheet.instances=[{id:'existing',partId:'unused',x:10,y:10,rotation:0,sheetIndex:0,locked:false}]
 expect(packDailyPlan(original).parts.map(p=>p.id)).toContain('unused')
})
it('produces the same part counts, runtime and issues after a structured-clone round trip', () => {
 const original=input();const before=buildDailyPlan(original).dailyPlan!;const after=withPlanningMemory(() => buildDailyPlan(unpackDailyPlan(structuredClone(packDailyPlan(original))))).dailyPlan!
 expect(after.orders).toEqual(before.orders);expect(after.issues).toEqual(before.issues)
 expect(after.cuts.map(c=>({parts:c.parts,seconds:c.seconds,material:c.material}))).toEqual(before.cuts.map(c=>({parts:c.parts,seconds:c.seconds,material:c.material})))
})

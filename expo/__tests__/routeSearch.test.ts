import { describe, expect, test } from 'bun:test';
import { addSavedRoute, EMPTY_ROUTE, filterByRoute, matchesRouteLocation, normalizeState, parseRouteLocation, parseSavedRoutes, reverseRoute, routeKey, validRoute } from '../utils/routeSearch';
const loads = [
  {id:'out', pickup:{city:'Las Vegas', state:'NV'}, delivery:{city:'Wildomar',state:'California'}},
  {id:'back', pickup:{city:'Wildomar',state:'CA'}, delivery:{city:'Las Vegas',state:'Nevada'}},
  {id:'other', pickup:{city:'Las Vegas',state:'New Mexico'}, delivery:{city:'Los Angeles',state:'CA'}},
  {id:'missing', pickup:{city:'Unknown',state:''}, delivery:{city:'Las Vegas',state:'NV'}},
];
const ids = (pickup:string,delivery:string) => filterByRoute(loads,{pickup,delivery}).map(l=>l.id);
describe('route search', () => {
  test('blank endpoints keep all authorized loads',()=>expect(filterByRoute(loads,EMPTY_ROUTE)).toEqual(loads));
  test('pickup and delivery match independently and directionally',()=>{expect(ids('Las Vegas, NV','Wildomar, CA')).toEqual(['out']); expect(ids('Wildomar, CA','Las Vegas, NV')).toEqual(['back']);});
  test('state names and abbreviations are interchangeable',()=>{expect(ids('Nevada','CA')).toEqual(['out']);expect(ids('California','Nevada')).toEqual(['back']);});
  test('city only matches both states intentionally; city-state is exact',()=>{expect(ids('Las Vegas','')).toEqual(['out','other']);expect(ids('Las Vegas NM','California')).toEqual(['other']);});
  test('blank destination and blank pickup support either side',()=>{expect(ids('CA','')).toEqual(['back']);expect(ids('','NV')).toEqual(['back','missing']);});
  test('handles case, whitespace, punctuation and accented city names',()=>{expect(ids('  las VEGAS , nv ','WILDOMAR')).toEqual(['out']); expect(matchesRouteLocation({city:'San José',state:'CA'},'San Jose, California')).toBe(true);});
  test('multi-word states and cities resolve correctly',()=>{expect(normalizeState('New Mexico')).toBe('NM');expect(parseRouteLocation('Salt Lake City Utah')).toEqual({city:'salt lake city',state:'UT'});expect(parseRouteLocation('New York')).toEqual({city:'',state:'NY'});});
  test('invalid explicit state is not treated as no filter',()=>{expect(validRoute({pickup:'Vegas, ZZ',delivery:''})).toBe(false);expect(ids('Vegas, ZZ','')).toEqual([]);});
  test('reverse exchanges only endpoints',()=>{expect(reverseRoute({pickup:'Nevada',delivery:'California'})).toEqual({pickup:'California',delivery:'Nevada'});});
  test('unknown state does not match state selection',()=>expect(matchesRouteLocation({city:'Unknown',state:''},'Nevada')).toBe(false));
  test('saved routes deduplicate equivalent cities and limit to eight',()=>{expect(routeKey({pickup:'NV',delivery:'CA'})).toBe(routeKey({pickup:'Nevada',delivery:'California'})); const saved = addSavedRoute([{pickup:'NV',delivery:'CA'}],{pickup:'Nevada',delivery:'California'});expect(saved).toHaveLength(1);expect(addSavedRoute(Array.from({length:8},(_,i)=>({pickup:'City '+i,delivery:'NV'})),{pickup:'Wildomar',delivery:'NV'})).toHaveLength(8);});
  test('bad storage is discarded while valid routes survive',()=>{expect(parseSavedRoutes(null)).toEqual([]); expect(parseSavedRoutes([{pickup:42}, {pickup:'',delivery:''},{pickup:'NV',delivery:'CA'},{pickup:'Nevada',delivery:'California'}])).toEqual([{pickup:'NV',delivery:'CA'}]);});
});

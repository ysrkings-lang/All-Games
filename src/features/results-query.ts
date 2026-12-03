import {queryOptions} from '@tanstack/react-query';
import {playerDashboard,resultStatements,operationalData} from './results.functions';
export const dashboardOptions=queryOptions({queryKey:['dashboard'],queryFn:()=>playerDashboard()});
export const operationsOptions=queryOptions({queryKey:['operations'],queryFn:()=>operationalData()});
export const statementOptions=(from:string,to:string)=>queryOptions({queryKey:['statements',from,to],queryFn:()=>resultStatements({data:{from,to}})});
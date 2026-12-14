const B=process.env.API_URL||"http://localhost:5000/api/v1";
let pass=0, fail=[];
const tok={};
async function call(who,method,path,body,opts={}){
  const h={}; if(tok[who]) h.Authorization="Bearer "+tok[who];
  let payload; if(body instanceof FormData) payload=body; else if(body!==undefined){h["Content-Type"]="application/json";payload=JSON.stringify(body);}
  const r=await fetch(B+path,{method,headers:h,body:payload});
  let j=null; const ct=r.headers.get("content-type")||""; try{ j= ct.includes("json")? await r.json(): await r.text(); }catch{}
  return {s:r.status,j};
}
function check(name,res,expect=[200,201]){
  const ok=expect.includes(res.s);
  if(ok) pass++; else fail.push(`${name} -> ${res.s} ${JSON.stringify(res.j).slice(0,220)}`);
  return res;
}
const id=(r)=>{const j=r.j||{}; if(j.id) return j.id; for(const k of Object.keys(j)){const v=j[k]; if(v&&typeof v==="object"){ if(v.id) return v.id; if(Array.isArray(v)&&v[0]?.id) return v[0].id; if(v.driver?.id) return v.driver.id; }}};
const run=Date.now().toString().slice(-6);
const m=(n)=>`9${n}${run}`.padEnd(10,"0").slice(0,10);

// ---- auth
let r=check("login admin",await call("a","POST","/auth/login",{mobile:(process.env.ADMIN_MOBILE||"9000000001"),password:(process.env.ADMIN_PASSWORD||"AdminPass12345!")})); tok.a=r.j?.token;
const mk=async(k,role,mob,first)=>{ const rr=check("register "+role,await call(k,"POST","/auth/register",{role,first_name:first,last_name:"Test",email:`${k}${run}@t.com`,mobile:mob,password:"Passw0rd!234"})); tok[k]=rr.j?.token; return rr.j?.user; };
const tUser=await mk("t","TRANSPORTER",m(1),"Trans");
const bUser=await mk("b","BROKER",m(2),"Brok");
const dUser=await mk("d","DRIVER",m(3),"Drive");
const t2User=await mk("t2","TRANSPORTER",m(4),"Other");
check("login driver",await call("d","POST","/auth/login",{mobile:m(3),password:"Passw0rd!234"}));
check("login wrong pw rejected",await call("x","POST","/auth/login",{mobile:m(3),password:"bad"}),[400,401]);
check("no token rejected",await call("x","GET","/freights"),[401]);
check("users me profile",await call("t","GET","/users/me/profile"));
check("users me update",await call("t","PUT","/users/me/profile",{first_name:"Trans",last_name:"Updated"}));
check("users list admin",await call("a","GET","/users"));
check("users list non-admin blocked",await call("t","GET","/users"),[403]);
// ---- companies
r=check("company create",await call("t","POST","/companies",{company_name:"Test Transport",company_type:"TRANSPORTER",phone:m(1),city:"Jaipur",state:"Rajasthan"})); const comp=id(r);
r=check("company create broker",await call("b","POST","/companies",{company_name:"Test Broker Co",company_type:"BROKER",city:"Delhi",state:"Delhi"})); const bcomp=id(r);
r=check("company create other",await call("t2","POST","/companies",{company_name:"Other Transport",company_type:"TRANSPORTER",city:"Pune",state:"MH"})); const comp2=id(r);
check("companies my",await call("t","GET","/companies/my"));
check("companies list admin",await call("a","GET","/companies"));
check("company get",await call("t","GET","/companies/"+comp));
check("company other blocked",await call("t","GET","/companies/"+comp2),[403,404]);
check("company update",await call("t","PUT","/companies/"+comp,{company_name:"Test Transport Ltd"}));
check("company verify admin",await call("a","PATCH","/companies/"+comp+"/verify",{verification_status:"VERIFIED"}));
check("admin company verify",await call("a","PATCH","/admin/companies/"+bcomp+"/verify",{verification_status:"VERIFIED"}));
// ---- drivers
check("driver lookup",await call("t","GET","/drivers/lookup?mobile="+m(3)));
r=check("driver create by mobile",await call("t","POST","/drivers",{mobile:m(3),company_id:comp,license_number:"RJ14"+run,license_expiry:"2031-01-01",city:"Jaipur",state:"Rajasthan",preferred_routes:"Jaipur - Delhi"})); const drv=id(r);
check("drivers list",await call("t","GET","/drivers"));
check("driver me",await call("d","GET","/drivers/me"));
check("driver get",await call("t","GET","/drivers/"+drv));
check("driver update",await call("t","PUT","/drivers/"+drv,{city:"Jaipur",address:"MI Road"}));
check("driver verify admin",await call("a","PATCH","/drivers/"+drv+"/verification",{verification_status:"VERIFIED"}));
check("admin drivers list",await call("a","GET","/admin/drivers"));
check("driver availability",await call("d","PATCH","/drivers/"+drv+"/availability",{availability_status:"AVAILABLE"}));
// ---- vehicles
r=check("vehicle create",await call("t","POST","/vehicles",{company_id:comp,driver_id:drv,vehicle_number:"RJ14GA"+run.slice(-4),vehicle_type:"TRUCK",capacity:10,capacity_unit:"TON",insurance_expiry:"2027-06-01"})); const veh=id(r);
check("vehicles list",await call("t","GET","/vehicles"));
check("vehicle get",await call("t","GET","/vehicles/"+veh));
check("vehicle update",await call("t","PUT","/vehicles/"+veh,{capacity:12}));
check("vehicle verify",await call("a","PATCH","/vehicles/"+veh+"/verify",{verification_status:"VERIFIED"}));
check("vehicle status",await call("t","PATCH","/vehicles/"+veh+"/status",{status:"ACTIVE_AVAILABLE"}));
check("driver vehicle list",await call("d","GET","/vehicles"));
// ---- locations
r=check("location create src",await call("t","POST","/locations",{location_name:"Jaipur Yard",city:"Jaipur",state:"Rajasthan",latitude:26.9124,longitude:75.7873})); const l1=id(r);
r=check("location create dst",await call("t","POST","/locations",{location_name:"Delhi Hub",city:"Delhi",state:"Delhi",latitude:28.6139,longitude:77.209})); const l2=id(r);
check("locations list",await call("t","GET","/locations"));
check("location get",await call("t","GET","/locations/"+l1));
check("location update",await call("t","PUT","/locations/"+l1,{location_name:"Jaipur Main Yard"}));
// ---- freight
const fb={company_id:comp,goods_type:"Marble",source_location_id:l1,destination_location_id:l2,vehicle_type:"TRUCK",required_capacity:8,capacity_unit:"TON",pickup_start:"2026-12-20T10:00",pickup_end:"2026-12-20T18:00",rate:25000};
r=check("freight create",await call("t","POST","/freights",fb)); const fr=id(r);
check("freight list",await call("t","GET","/freights"));
check("freight get",await call("t","GET","/freights/"+fr));
check("freight update",await call("t","PUT","/freights/"+fr,{description:"Handle with care"}));
check("freight publish",await call("t","PATCH","/freights/"+fr+"/publish"));
check("freight other transporter blocked",await call("t2","GET","/freights/"+fr),[403,404]);
r=check("broker freight create",await call("b","POST","/freights",{...fb,company_id:bcomp})); const bfr=id(r);
check("broker sees own freights",await call("b","GET","/freights"));
// ---- matching + assignment
check("matching for freight",await call("t","GET","/assignments/matching/"+fr));
check("driver matching list",await call("d","GET","/assignments/matching/freights"));
r=check("assignment create",await call("t","POST","/assignments",{freight_id:fr,driver_id:drv,vehicle_id:veh})); const asg=id(r);
check("assignments list t",await call("t","GET","/assignments"));
check("assignments list d",await call("d","GET","/assignments"));
check("assignment get",await call("t","GET","/assignments/"+asg));
check("driver notif list",await call("d","GET","/notifications"));
check("assignment accept (driver)",await call("d","PATCH","/assignments/"+asg+"/accept"));
check("assignment confirm",await call("t","PATCH","/assignments/"+asg+"/status",{status:"ASSIGNED"}));
// ---- trips
r=check("trip create",await call("t","POST","/trips",{assignment_id:asg})); const trip=id(r);
check("trip duplicate rejected",await call("t","POST","/trips",{assignment_id:asg}),[400,409]);
check("trips list d",await call("d","GET","/trips"));
check("trip get",await call("d","GET","/trips/"+trip));
for(const st of ["PICKUP_STARTED","PICKED_UP","IN_TRANSIT","DELIVERED"]) check("trip -> "+st,await call("d","PATCH","/trips/"+trip+"/status",{status:st}));
const fd=new FormData(); fd.append("pod",new Blob([Buffer.from("%PDF-1.4 test")],{type:"application/pdf"}),"pod.pdf");
check("pod upload",await call("d","POST","/trips/"+trip+"/pod",fd));
r=check("pod list",await call("t","GET","/trips/"+trip+"/pod")); const podId=r.j?.data?.[0]?.id||r.j?.documents?.[0]?.id;
if(podId) check("pod file",await call("t","GET",`/trips/${trip}/pod/${podId}/file`));
check("trip notes",await call("t","PATCH","/trips/"+trip+"/notes",{notes:"Delivered ok"}));
check("trip close",await call("t","PATCH","/trips/"+trip+"/status",{status:"CLOSED"}));
check("freight after trip",await call("t","GET","/freights/"+fr));
// ---- bilty
r=check("bilty create",await call("t","POST","/bilties",{company_id:comp,freight_id:fr,consignor_name:"ABC Ltd",consignee_name:"XYZ Traders",pickup_location_id:l1,destination_location_id:l2,vehicle_id:veh,driver_id:drv,goods_type:"Marble",packages:20,weight:8,weight_unit:"TON",declared_value:100000,freight_charge:25000,other_charges:500})); const bil=id(r);
check("bilty list",await call("t","GET","/bilties"));
check("bilty get",await call("t","GET","/bilties/"+bil));
check("bilty update",await call("t","PUT","/bilties/"+bil,{consignee_name:"XYZ Traders Pvt"}));
check("bilty status",await call("t","PATCH","/bilties/"+bil+"/status",{status:"ASSIGNED"}));
// ---- documents
check("document create",await call("t","POST","/documents",{document_type:"RC",entity_type:"VEHICLE",entity_id:veh,file_name:"rc.pdf",file_url:"https://example.com/rc.pdf",document_number:"RC123",expiry_date:"2027-01-01"}));
r=check("documents list",await call("t","GET","/documents")); const doc=r.j?.data?.[0]?.id;
if(doc){check("document get",await call("t","GET","/documents/"+doc)); check("document verify",await call("a","PATCH","/documents/"+doc+"/verify",{verification_status:"VERIFIED"}));}
// ---- notifications / payments / vendors
r=check("notifications",await call("d","GET","/notifications")); const nid=r.j?.data?.[0]?.id;
if(nid) check("notif read",await call("d","PATCH","/notifications/"+nid+"/read"));
check("notif read-all",await call("d","PATCH","/notifications/read-all"));
check("payments list",await call("t","GET","/payments"));
check("payment create",await call("t","POST","/payments",{reference_type:"TRIP",reference_id:trip,amount:25000,payment_method:"CASH",payee_company_id:comp}));
check("vendor add",await call("t","POST","/vendors",{vendor_company_id:bcomp,notes:"preferred"}));
check("vendors list",await call("t","GET","/vendors"));
check("broker vendors list",await call("b","GET","/vendors"));

// ---- TENANT ISOLATION (t2 = another transporter, b = broker)
const deny=[403,404];
check("t2 cannot read company",await call("t2","GET","/companies/"+comp),deny);
check("t2 cannot read driver",await call("t2","GET","/drivers/"+drv),deny);
check("t2 cannot read vehicle",await call("t2","GET","/vehicles/"+veh),deny);
check("t2 cannot read freight",await call("t2","GET","/freights/"+fr),deny);
check("t2 cannot read assignment",await call("t2","GET","/assignments/"+asg),deny);
check("t2 cannot read trip",await call("t2","GET","/trips/"+trip),deny);
check("t2 cannot read bilty",await call("t2","GET","/bilties/"+bil),deny);
check("t2 cannot update vehicle",await call("t2","PUT","/vehicles/"+veh,{capacity:1}),deny);
check("t2 cannot update driver",await call("t2","PUT","/drivers/"+drv,{city:"X"}),deny);
check("t2 cannot update freight",await call("t2","PUT","/freights/"+fr,{description:"x"}),deny);
check("t2 cannot update bilty",await call("t2","PUT","/bilties/"+bil,{consignee_name:"x"}),deny);
check("t2 cannot cancel trip",await call("t2","PATCH","/trips/"+trip+"/cancel"),deny.concat([400]));
check("t2 cannot read trip pod",await call("t2","GET","/trips/"+trip+"/pod"),deny);
check("b cannot read t vehicle",await call("b","GET","/vehicles/"+veh),deny);
check("b cannot read t driver",await call("b","GET","/drivers/"+drv),deny);
check("b cannot read t bilty",await call("b","GET","/bilties/"+bil),deny);
check("b cannot read t freight",await call("b","GET","/freights/"+fr),deny);
check("b cannot read t trip",await call("b","GET","/trips/"+trip),deny);
check("b can read own freight",await call("b","GET","/freights/"+bfr));
const cnt=async(who,p)=>{const x=await call(who,"GET",p);const j=x.j||{};const arr=j.data||j.drivers||j.vehicles||j.bilties||j.trips||j.freights||[];return Array.isArray(arr)?arr.length:-1};
for(const p of ["/drivers","/vehicles","/freights","/assignments","/trips","/bilties","/documents"]){
  const n=await cnt("t2",p); if(n===0) pass++; else fail.push("t2 list "+p+" leaks "+n+" rows");
  const nb=await cnt("b",p); if(["/freights"].includes(p)) { if(nb===1) pass++; else fail.push("broker list "+p+" expected 1 got "+nb);} else if(nb===0) pass++; else fail.push("broker list "+p+" leaks "+nb+" rows");
}
// ---- CONFLICT + VERIFICATION RULES
r=await call("t","POST","/freights",fb); const f2=id(r); await call("t","PATCH","/freights/"+f2+"/publish");
r=await call("t","POST","/freights",fb); const f3=id(r); await call("t","PATCH","/freights/"+f3+"/publish");
r=check("assign f2",await call("t","POST","/assignments",{freight_id:f2,driver_id:drv,vehicle_id:veh})); const a2=id(r);
check("driver accepts f2",await call("d","PATCH","/assignments/"+a2+"/accept"));
check("conflicting assignment f3 rejected",await call("t","POST","/assignments",{freight_id:f3,driver_id:drv,vehicle_id:veh}),[400,409]);
check("other driver cannot accept",await call("b","PATCH","/assignments/"+a2+"/accept"),[403,404]);
// unverified vehicle excluded
r=check("vehicle2 create",await call("t","POST","/vehicles",{company_id:comp,vehicle_number:"RJ14ZZ"+run.slice(-4),vehicle_type:"TRUCK",capacity:10,capacity_unit:"TON"})); const veh2=id(r);
check("unverified vehicle cannot be assigned",await call("t","POST","/assignments",{freight_id:f3,driver_id:drv,vehicle_id:veh2}),[400,409]);

// ================= NEW API TESTS =================
// reject without reason (default reason), then driver requests a freight himself
check("transporter cancels a2",await call("t","PATCH","/assignments/"+a2+"/cancel"));
r=await call("t","POST","/freights",fb); const f4=id(r); await call("t","PATCH","/freights/"+f4+"/publish");
r=check("offer f4",await call("t","POST","/assignments",{freight_id:f4,driver_id:drv,vehicle_id:veh})); const a4=id(r);
check("driver rejects without reason",await call("d","PATCH","/assignments/"+a4+"/reject"));
check("driver cannot request unpublished",await call("d","POST","/assignments/request",{freight_id:fr}),[400,404,409]);
r=check("driver requests f3",await call("d","POST","/assignments/request",{freight_id:f3})); const a3=id(r);
check("transporter sees REQUESTED",await call("t","GET","/assignments/"+a3));
check("transporter accepts request",await call("t","PATCH","/assignments/"+a3+"/accept"));
check("transporter confirms request",await call("t","PATCH","/assignments/"+a3+"/status",{status:"ASSIGNED"}));
check("non-driver cannot use /request",await call("t","POST","/assignments/request",{freight_id:f3}),[403]);
// POST aliases + PRD endpoints
check("freight matches alias",await call("t","GET","/freights/"+f3+"/matches"),[200,400]);
check("driver/freights alias",await call("d","GET","/driver/freights"));
check("users/me",await call("t","GET","/users/me"));
check("users/me update",await call("t","PUT","/users/me",{first_name:"Trans"}));
check("drivers/:id/trips",await call("t","GET","/drivers/"+drv+"/trips"));
check("drivers/:id/trips self",await call("d","GET","/drivers/"+drv+"/trips"));
check("drivers/:id/trips other blocked",await call("t2","GET","/drivers/"+drv+"/trips"),[403,404]);
check("vehicles/:id/documents",await call("t","GET","/vehicles/"+veh+"/documents"));
check("vehicles/:id/documents other blocked",await call("t2","GET","/vehicles/"+veh+"/documents"),[403,404]);
r=await call("t","GET","/bilties/"+bil+"/pdf"); check("bilty pdf",r); if(typeof r.j!=="string"||!r.j.startsWith("%PDF")) fail.push("bilty pdf is not a PDF");
check("bilty pdf other blocked",await call("t2","GET","/bilties/"+bil+"/pdf"),[403,404]);
check("trip POST status alias",await call("t","POST","/trips/"+trip+"/status",{status:"CLOSED"}),[200,400]);
// auth refresh
r=await call("x","POST","/auth/login",{mobile:m(1),password:"Passw0rd!234"}); const rt=r.j?.refresh_token; if(rt) pass++; else fail.push("login has no refresh_token");
r=check("auth refresh",await call("x","POST","/auth/refresh",{refresh_token:rt})); if(!r.j?.token) fail.push("refresh returned no token");
check("auth refresh bad token",await call("x","POST","/auth/refresh",{refresh_token:"abc"}),[401]);
check("access token is not a refresh token",await call("x","POST","/auth/refresh",{refresh_token:tok.t}),[401]);
// dashboards
for(const [who,l] of [["t","transporter"],["b","broker"],["d","driver"],["a","admin"]]) { r=check("dashboard "+l,await call(who,"GET","/dashboard/summary")); if(!r.j?.data) fail.push("dashboard "+l+" empty"); }
check("alerts transporter",await call("t","GET","/dashboard/alerts"));
check("alerts driver blocked",await call("d","GET","/dashboard/alerts"),[403]);
check("reports summary t",await call("t","GET","/reports/summary"));
check("reports summary range",await call("t","GET","/reports/summary?from=2026-01-01&to=2026-12-31"));
check("reports summary admin",await call("a","GET","/reports/summary"));
check("reports driver blocked",await call("d","GET","/reports/summary"),[403]);
// masters + settings
r=check("masters all",await call("t","GET","/masters")); if(!r.j?.data?.VEHICLE_TYPE?.length) fail.push("masters VEHICLE_TYPE empty");
check("masters by type",await call("d","GET","/masters/goods_category"));
r=check("master create admin",await call("a","POST","/masters",{master_type:"GOODS_CATEGORY",code:"TEST"+run,label:"Test category"}),[201]); const mid=id(r);
check("master duplicate rejected",await call("a","POST","/masters",{master_type:"GOODS_CATEGORY",code:"TEST"+run,label:"x"}),[409]);
check("master create non-admin blocked",await call("t","POST","/masters",{master_type:"X",code:"Y",label:"Z"}),[403]);
check("master update",await call("a","PATCH","/masters/"+mid,{label:"Renamed"}));
check("master disable",await call("a","DELETE","/masters/"+mid));
r=check("config",await call("d","GET","/config")); if(r.j?.data?.require_verification!==true) fail.push("config flags missing");
check("settings list admin",await call("a","GET","/admin/settings"));
check("settings list non-admin blocked",await call("t","GET","/admin/settings"),[403]);
check("setting update",await call("a","PUT","/admin/settings/gps_tracking_enabled",{value:"false"}));
check("templates list",await call("a","GET","/admin/notification-templates"));
check("template update",await call("a","PUT","/admin/notification-templates/TRIP_STATUS",{title:"Trip {{status}}"}));
// notifications for driver
r=check("driver notifications",await call("d","GET","/notifications?limit=100")); const types=(r.j?.data||[]).map(x=>x.notification_type); for(const need of ["ASSIGNMENT_OFFERED","FREIGHT_MATCH","TRIP_STATUS"]) { if(types.includes(need)) pass++; else fail.push("driver never got notification "+need); }
r=check("transporter notifications",await call("t","GET","/notifications?limit=100")); const tt=(r.j?.data||[]).map(x=>x.notification_type); for(const need of ["ASSIGNMENT_STATUS","POD_UPLOADED"]) { if(tt.includes(need)) pass++; else fail.push("transporter never got notification "+need); }
// deactivated user
r=await mk("z","DRIVER",m(9),"Zed"); const zid=r?.id;
check("admin deactivates user",await call("a","PATCH","/users/"+zid+"/status",{isActive:false}));
await new Promise(r=>setTimeout(r,16000));
check("deactivated user token rejected",await call("z","GET","/users/me"),[401]);
check("deactivated user cannot login",await call("x","POST","/auth/login",{mobile:m(9),password:"Passw0rd!234"}),[401,403]);

// ---- admin
for(const p of ["dashboard","users","companies","drivers","vehicles","freights","bilties","assignments","audit-logs","reports"]) check("admin "+p,await call("a","GET","/admin/"+p));
check("audit-logs",await call("a","GET","/audit-logs"));
check("admin-only blocked",await call("t","GET","/admin/dashboard"),[403]);
console.log("PASS",pass,"FAIL",fail.length); fail.forEach(f=>console.log(" ✗",f));

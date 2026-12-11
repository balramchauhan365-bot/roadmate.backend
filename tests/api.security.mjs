const B=process.env.API_URL||"http://localhost:5000/api/v1"; const tok={}; let pass=0; const fail=[];
async function call(who,method,path,body){const h={};if(tok[who])h.Authorization="Bearer "+tok[who];let p;if(body!==undefined){h["Content-Type"]="application/json";p=JSON.stringify(body);}const r=await fetch(B+path,{method,headers:h,body:p});let j=null;try{j=await r.json()}catch{}return{s:r.status,j}}
const chk=(n,r,exp)=>{ if(exp.includes(r.s)) pass++; else fail.push(`${n} -> ${r.s} ${JSON.stringify(r.j).slice(0,160)}`)};
const run=Date.now().toString().slice(-6); const mob=(n)=>`8${n}${run}`.padEnd(10,"0").slice(0,10);
// self-register as ADMIN must fail
chk("register as ADMIN blocked",await call("x","POST","/auth/register",{role:"ADMIN",first_name:"Evil",mobile:mob(1),password:"Passw0rd!234"}),[400,403]);
chk("register bad role",await call("x","POST","/auth/register",{role:"SUPERUSER",first_name:"Evil",mobile:mob(2),password:"Passw0rd!234"}),[400]);
chk("register weak password",await call("x","POST","/auth/register",{role:"DRIVER",first_name:"A",mobile:mob(3),password:"123"}),[400]);
chk("register missing fields",await call("x","POST","/auth/register",{}),[400]);
chk("register invalid mobile",await call("x","POST","/auth/register",{role:"DRIVER",first_name:"A",mobile:"abc",password:"Passw0rd!234"}),[400]);
let r=await call("t","POST","/auth/register",{role:"TRANSPORTER",first_name:"S",mobile:mob(4),password:"Passw0rd!234"}); tok.t=r.j?.token;
chk("duplicate mobile",await call("x","POST","/auth/register",{role:"TRANSPORTER",first_name:"S",mobile:mob(4),password:"Passw0rd!234"}),[409]);
r=await call("b","POST","/auth/register",{role:"BROKER",first_name:"B",mobile:mob(5),password:"Passw0rd!234"}); tok.b=r.j?.token;
r=await call("d","POST","/auth/register",{role:"DRIVER",first_name:"D",mobile:mob(6),password:"Passw0rd!234"}); tok.d=r.j?.token;
// privilege escalation via profile update
chk("user cannot set own role",await call("t","PUT","/users/me/profile",{role:"ADMIN",first_name:"S"}),[200,400]);
r=await call("t","GET","/users/me/profile"); if(r.j?.data?.role==="TRANSPORTER") pass++; else fail.push("role escalated! "+JSON.stringify(r.j).slice(0,100));
// RBAC matrix
r=await call("t","POST","/companies",{company_name:"Sec Co",company_type:"TRANSPORTER",city:"Jaipur"}); 
chk("broker cannot add driver",await call("b","POST","/drivers",{mobile:mob(6),license_number:"X1"+run}),[403]);
chk("broker cannot add vehicle",await call("b","POST","/vehicles",{vehicle_number:"RJ99"+run,vehicle_type:"TRUCK"}),[403]);
chk("driver cannot add vehicle",await call("d","POST","/vehicles",{vehicle_number:"RJ98"+run,vehicle_type:"TRUCK"}),[403]);
chk("driver cannot create freight",await call("d","POST","/freights",{goods_type:"x"}),[403]);
chk("driver cannot create company",await call("d","POST","/companies",{company_name:"x",company_type:"TRANSPORTER"}),[403]);
chk("driver cannot create bilty",await call("d","POST","/bilties",{}),[403]);
chk("driver cannot list users",await call("d","GET","/users"),[403]);
chk("driver cannot admin",await call("d","GET","/admin/users"),[403]);
chk("driver cannot verify vehicle",await call("d","PATCH","/vehicles/"+"00000000-0000-0000-0000-000000000000"+"/verify",{verification_status:"VERIFIED"}),[403]);
chk("transporter cannot self-verify company",await call("t","PATCH","/companies/00000000-0000-0000-0000-000000000000/verify",{verification_status:"VERIFIED"}),[403]);
chk("transporter cannot read audit",await call("t","GET","/audit-logs"),[403]);
chk("broker cannot create trip",await call("b","POST","/trips",{assignment_id:"x"}),[403,400,404]);
// bad tokens
chk("garbage token",await call("g","GET","/users/me"),[401]);
tok.g="eyJhbGciOiJIUzI1NiJ9.e30.abc"; chk("forged token",await call("g","GET","/users/me"),[401]);
tok.g="Bearer"; chk("malformed header",await call("g","GET","/freights"),[401]);
// injection-ish input
for(const p of ["/freights?search=' OR 1=1 --","/vehicles?search='; DROP TABLE users;--","/drivers?search=%27%20OR%201%3D1","/bilties?status=' OR '1'='1"]) chk("injection "+p,await call("t","GET",p),[200,400]);
const alive=await call("t","GET","/users/me"); chk("users table still alive",alive,[200]);
// bad input shouldn't 500
chk("freight bad body",await call("t","POST","/freights",{company_id:"nope"}),[400,403,404]);
chk("bad uuid get",await call("t","GET","/freights/not-a-uuid"),[400,404]);
chk("vehicle negative capacity",await call("t","POST","/vehicles",{company_id:"x",vehicle_number:"RJ1",vehicle_type:"TRUCK",capacity:-5}),[400,403,404]);
// pagination and filters
for(const p of ["/freights?page=1&limit=5","/freights?status=PUBLISHED","/vehicles?page=1&limit=2","/drivers?page=1&limit=2","/bilties?page=1&limit=2","/trips?status=CLOSED","/assignments?status=OFFERED","/notifications?page=1&limit=3","/locations?search=jaipur","/documents?entity_type=VEHICLE"]) chk("list "+p,await call("t","GET",p),[200]);
console.log("PASS",pass,"FAIL",fail.length); fail.forEach(f=>console.log(" ✗",f));

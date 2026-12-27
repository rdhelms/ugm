// Programs written for UGM in PICO-8's form of Lua, on machines/lua and on z8lua (https://github.com/samhocevar/z8lua, MIT and WTFPL 2),
// the form of Lua that zepto8, an open-source player of PICO-8's cartridges, has: each prints results of the language and of its
// functions, or ends with an error. RESULTS has the first 128 bits of the SHA-256 of what z8lua prints; test/pico8-original.test.ts
// builds it from its source and requires exactly these. The unit of the result is one program.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { LuaRun, luaDesign } from './lua.ts';
import { resultOf } from './lua-programs.ts';

export const PROGRAMS: Record<string, string> = {
  'arithmetic': String.raw`
-- every operation on a set of numbers
local v={0,1,-1,2,3,7,10,0.5,-0.5,0.25,1.5,-1.5,0x0.0001,-0x0.0001,0x7fff,0x7fff.ffff,0x8000,0x8000.0001,100,-100,255,256,31,32,33,-31,-32,-33,1/3,-1/3,12345.678,0x.8,180.5,"5","0x10","-3.5"}
local h=0

for i=1,#v do for j=1,#v do local a,b=v[i],v[j]
 local s=i..','..j..':'
 s=s..tostr(a+b,1)..' '..tostr(a-b,1)..' '..tostr(a*b,1)..' '..tostr(a/b,1)..' '..tostr(a%b,1)..' '..tostr(a\b,1)..' '..tostr(a&b,1)..' '..tostr(a|b,1)..' '..tostr(a^^b,1)
 s=s..' '..tostr(a<<b,1)..' '..tostr(a>>b,1)..' '..tostr(a>>>b,1)..' '..tostr(a<<>b,1)..' '..tostr(a>><b,1)
 s=s..' '..tostr(-a,1)..tostr(~a,1)..tostr(max(a,b),1)..tostr(min(a,b),1)..tostr(mid(a,b,3),1)..tostr(atan2(a,b),1)
 s=s..' '..tostr(shl(a,b),1)..tostr(shr(a,b),1)..tostr(lshr(a,b),1)..tostr(rotl(a,b),1)..tostr(rotr(a,b),1)..tostr(band(a,b),1)..tostr(bor(a,b),1)..tostr(bxor(a,b),1)
 if type(a)==type(b) then s=s..tostr(a<b)..tostr(a<=b)..tostr(a==b) end
 printh(s)
end end
for i=1,#v do local a=v[i] printh(a..' '..tostr(a)..' '..tostr(flr(a),1)..tostr(ceil(a),1)..tostr(abs(a),1)..tostr(sgn(a),1)..tostr(sqrt(a),1)..tostr(sin(a),1)..tostr(cos(a),1)..tostr(bnot(a),1)..' '..tostr(a,3)..' '..tostr(a,2)) end`,
  'syntax': String.raw`
local x=5
if (x==5) printh("a")
if (x==4) printh("b") else printh("c")
if (x==5) x+=1 x*=2 printh(x)
if (x~=5) if (x==12) printh("nested")
printh"after"
while (x>5) x-=3 printh(x)
local t={a={b=1},n=0}
t.a.b+=4 printh(t.a.b) t.a.b..="z" printh(t.a.b)
t["n"]-=1 t.n*=7 printh(t.n) t.n/=2 printh(t.n) t.n\=1 printh(t.n) t.n%=5 printh(t.n) t.n^=3 printh(t.n)
t.n&=6 t.n|=9 t.n^^=3 printh(t.n) t.n<<=3 printh(t.n) t.n>>=1 printh(t.n) t.n>>>=1 t.n<<>=17 printh(t.n) t.n>><=3 printh(t.n)
local function f(n) printh("f"..n) return {v=n} end
f(1).v+=1
t[f(2).v]=3 t[f(2).v]+=t[2]*2+1 printh(t[2])
local i=1 local a={10,20,30} a[i]+=5 a[i+1]+=a[i] printh(a[1]..' '..a[2])
x+=1+2*3 printh(x) x-=1-2 printh(x)
if x != 3 then printh("ne") end // comment
printh(7\2) printh(-7\2) printh(7&3|8) printh(1<<4) printh(5^^1) printh(~5) printh(2^3^2) printh(-2^2) printh(1+2 ..3+4)
printh(0b1011) printh(0xf.f) printh(0x.8) printh(.5) printh(1.) printh(3 .."")
goto l1
printh("skipped")
::l1:: printh("l1")
for i=1,3 do if (i==2) goto cont
 printh(i) ::cont:: end
for i=3,1,-1 do printh(i) end for i=1,2,0.25 do printh(i) end for i=32766,32767 do printh(i) end for i=-32767,-32768,-1 do printh(i) end for i=1,0 do printh("no") end for i="1","3" do printh(i) end
for i=0,0 do printh("one") end for i=1,3,0 do printh("zero") break end
local function g() if (x==1) return
 return 5 end printh(tostr(g()))
local function va(...) local a,b=... return ... end
printh(#pack(va(1,2,3))) repeat local z=1 until z==1
if (true) printh("x") printh("y")
if (not true) printh("x") printh("y")
if x==0 then printh(1) elseif x==13 then printh(13) else printh(2) end`,
  'tables, functions and coroutines': String.raw`
local t={} for i=1,50 do t[i]=i*i end for i=1,50,3 do t[i]=nil end
local s='' for k,v in pairs(t) do s=s..k..'='..v..' ' end printh(s) printh(#t)
local t={} for i=1,60 do t[i*0.37-7]=i end local s='' for k,v in pairs(t) do s=s..k..'='..v..' ' end printh(s)
local t={} for i=1,40 do t["k"..i]=i t[-i]=i t[i*1000]=i end local s='' for k,v in pairs(t) do s=s..k..'='..v..' ' end printh(s) printh(#t)
local t={5,6,7,x=1,y=2,[10]=3,[true]=9} local s='' for k,v in pairs(t) do s=s..tostr(k)..'='..v..' ' end printh(s)
for i=1,30 do t[i%7+0.5]=i t[i%9]=nil t[i*3]=i end local s='' for k,v in pairs(t) do s=s..tostr(k)..'='..v..' ' end printh(s) printh(#t)
local t={} add(t,1) add(t,2) add(t,3,1) add(t,4,2) add(t,5,99) printh(#t) for v in all(t) do printh(v) if (v==4) del(t,4) end printh(deli(t)..deli(t,1)..#t..count(t)) printh(tostr(del(t,77))..tostr(deli({}))..tostr(add(nil,1)))
foreach({1,2,3},function(x) printh(x) end) for v in all(nil) do printh"no" end
for i,v in ipairs({1,2,nil,4}) do printh(i..v) end for k,v in pairs(nil) do end
local a,b,c=unpack({1,2,3}) printh(a+b+c) printh(#pack(unpack({1,2,3,4},2,3))) printh(pack(1,nil,3).n)
local m=setmetatable({},{__index=function(t,k) return k..'!' end,__add=function(a,b) return "add" end,__idiv=nil,__concat=function() return "cat" end,__call=function(s,x) return x end,__len=function() return 42 end,__eq=function() return true end,__lt=function() return true end,__unm=function() return "neg" end,__shl=function() return "shl" end,__lshr=function() return 'lshr' end,__and=function() return 'and' end,__not=function() return "not" end,__peek=function() return "peek" end})
printh(m.foo) printh(m+1) printh(1+m) printh(m..1) printh(m(7)) printh(#m) printh(m<m) printh(-m) printh(m<<1) printh(m>>>1) printh(m&1) printh(~m) printh(@m)
local co=cocreate(function(a) printh(a) local b=yield(a+1) printh(b) foreach({1,2},function(x) yield(x) end) error() end)
printh(costatus(co)) for i=1,6 do local ok,v=coresume(co,i) printh(tostr(ok)..' '..(ok and tostr(v) or 'e')..' '..costatus(co)) end
printh(type(nil)..type(1)..type("")..type({})..type(type)..type(co)) printh(#pack(type()))
do local _ENV=setmetatable({z=5},{__index=_ENV}) printh(z) y=9 end printh(tostr(y))
printh(rawequal(m,m)) printh(rawlen({1,2})) printh(tostr(rawget(m,"foo"))) rawset(m,"foo",3) printh(m.foo) printh(tostr(next({})))
local z=0 for i=1,2000 do local q={i,i+1,{i}} z+=q[3][1]\100 end printh(z) printh(mid(3,1,2)..mid(1,2,3)..max(3)..min(3)..flr()..max("4",2))`,
  'text': String.raw`
for s in all{"","1","12.5"," 7 ","0x","0x1","0x0b","0x0b11","0x0x1","0x1.8","0xffff","0x12345.6789abc","0b101","0b1.01","0b2","0b","1e3","1e","nan","inf","-5","- 5","+5","-0x8",".5",".","5.","99999","-99999","32767.9999999","32768","1 2","0X1F","0B11","1e-3","0.00001","0.000008","0x.8","0x1p4","1x","123456789012345678","99999999999999999999999"} do
 local n=tonum(s) printh('['..s..']='..tostr(n,1)..' '..tostr(n)) end
printh(tostr(tonum(true))..tostr(tonum(false))..tostr(tonum(3))..tostr(tonum(nil)))
printh(tostr()..'|'..tostr(nil)..'|'..tostr(true)..'|'..tostr({})..'|'..tostr(all)..'|'..tostr(printh)..'|'..tostr("a",1)..'|'..tostr(cocreate(all)))
printh(tostr(setmetatable({},{__tostring=function() return "hey" end})))
for i=0,65535,97 do local x=(i-32768)+i/70000 printh(x..' '..(x/1000)..' '..tostr(x/100,2)) end
for i=0,40 do printh(i/32 ..' '..-i/32 ..' '..i/65536 *3) end
printh(chr(65,66.7,"67",256+68)..chr())
printh(ord("abc")..ord("abc",2)..ord("abc",3)) printh(tostr(ord("abc",4))..tostr(ord("abc",-1))..tostr(ord("",1)))
local a,b,c,d=ord("hello",2,3) printh(a..' '..b..' '..c..tostr(d))
local a,b,c,d=ord("hello",4,30) printh(a..' '..b..tostr(c)..tostr(d))
printh(#pack(ord("x",nil))..#pack(ord("xyz",1,-1))..#pack(ord("xyz","2","2")))
printh(sub("hello",2)..sub("hello",2,3)..sub("hello",-3)..sub("hello",-3,-2)..sub("hello",0,1)..sub("hello",4,99).."|"..sub("hello",5,4).."|")
local s="hello" printh(s[1]..s[5]..s[-1]..s[-5]..tostr(s[0])..tostr(s[6])..tostr(s[-6])..s[2.7]) printh(("xyz")[2])
local function show(t) if not t then printh(tostr(t)) return end local s=#t..':' for v in all(t) do s=s..type(v)..'<'..tostr(v)..'>' end printh(s) end
show(split("1,2,3")) show(split("a,b,,c,")) show(split("")) show(split("abc","")) show(split("one:2:3",":",false)) show(split("one:2:3",":")) show(split("12345678",3)) show(split("12345678",3,false)) show(split("abc",1)) show(split("a b c"," ")) show(split(nil)) show(split("1,0x10,0b11, 5 ,x5,1e2")) show(split("abcdef",0)) show(split(",")) show(split("aXXb","XX"))
printh("a".."b"..1 ..2.5) printh(1 ..'') printh(-0x.0001 ..'') printh("1"+1) printh("0x10"*2) printh(10 .."") printh("\*\#\-\|\+\^\65\x41\z   b"=="\1\2\3\4\5\6AAb")
printh("a"<"b") printh("a"<"B") printh("abc"<"abd") printh("" < "a") printh("\xff">"a") printh(#"abc") printh([[
x
y]])`,
  'angles': String.raw`
local s=''
for i=0,0x1fff do local x=i>>>12 local y=x-1
 s=s..tostr(sin(x),1)..tostr(cos(y),1)..tostr(atan2(x,1-x),1)..tostr(atan2(-1,x),1)..tostr(sqrt(x*37),1)
 if i%4==0 then printh(s) s='' end end
local x=0x8000 for i=0,3000 do x=x+21.8437 printh(tostr(x)..tostr(sin(x),1)..tostr(cos(x),1)..tostr(sqrt(x),1)..tostr(atan2(x,i),1)..tostr(atan2(i,x),1)) end`,
  'error: a field of nil': String.raw`
local a={}
printh(a.b.c)`,
  'error: a call without an end': String.raw`
local function f() f() end f()`,
  'error: a text without an end': String.raw`
x=="a`,
  'error: a loop without an end': String.raw`
for i=1,3 do
printh(1)`,
  'error: a call of nil in a table': String.raw`
local t={} t.a.b()`,
  'error: the length of nil': String.raw`
printh(#nil)`,
  'error: a table joined to a number': String.raw`
a=1 a..={}`,
  'error: a method that is not there': String.raw`
local a={} a:foo()`,
  'error: a call of nil': String.raw`
local q
q()`,
  'error: a field of a variable that is nil': String.raw`
foo.x=1`,
  'error: a number and a table': String.raw`
printh(1+{})`,
  'error: a loop to a text': String.raw`
local s="a" for i=1,s do end`,
  'error: nil as a key': String.raw`
x={} x[nil]=1`,
  'error: a number compared with a text': String.raw`
printh(1<"a")`,
  'error: an if without then': String.raw`
if (x) y=1
if x y=1`,
  'error: nil added': String.raw`
x=3 x+=nil`,
};

export const RESULTS: Record<string, string> = {
  'arithmetic': '8868f8b067b49af5faf5012cafd14357',
  'syntax': '66b74c488c586d666af848b6a4d07ae0',
  'tables, functions and coroutines': '2a863de7b809eabf2f974c655a8f84f4',
  'text': '4d4599435b6a74cdab1ad468c2424f98',
  'angles': '3ef19367b709b58009b9d9786d4d8a1d',
  'error: a field of nil': '9c12330a540e012c43ca2f1a8ecbe3fd',
  'error: a call without an end': '1bb3f341cb3bcf77b38308c655c8e03e',
  'error: a text without an end': '6c730271e61e54ba29fd20cbb01fb0e0',
  'error: a loop without an end': '840be8622ea51bcec5928a75f94e6120',
  'error: a call of nil in a table': 'bdbec76150719775ba26e12df4adb90e',
  'error: the length of nil': 'c854d663dfcc260a29b7c2d1bad72135',
  'error: a table joined to a number': '06fea722c52189e47fdd779112e85395',
  'error: a method that is not there': 'c212f0bd7a7e38c4608aaba5c164567e',
  'error: a call of nil': 'ed4db03d476f69d36d0534caad40507f',
  'error: a field of a variable that is nil': 'ced2e907e0f78f2261bac8d7d4b9cc8a',
  'error: a number and a table': '7eeca61900541be5bdb0591bd08d459e',
  'error: a loop to a text': '6558e2ed414d6b791c13baca3aa8e6cc',
  'error: nil as a key': '22fde6bdc4fc911ff6b6b9c41fc33dff',
  'error: a number compared with a text': '588a35df3af3660ea3ab16af78454b07',
  'error: an if without then': 'e7ca5511856174cb3095bb9fa110412a',
  'error: nil added': '97332c4f1801a92f94d9a1a83eb1a7f9',
};

// What a program prints, with its error's message if one ends it.
export async function printer(env: Pick<CheckEnv, 'text'>): Promise<(program: string) => string> {
  const design = await luaDesign(env, undefined, 'lua_bench_pico8');
  return (program) => {
    const run = new LuaRun(design, program, 4_000_000, 'bench.');
    return run.printed + (run.error === null ? '' : `ERROR ${run.error}\n`);
  };
}

export const luaPico8: Check = {
  id: 'lua-pico8',
  machine: 'lua',
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const print = await printer(env);
    const items: ItemResult[] = [];
    for (const [name, program] of Object.entries(PROGRAMS)) {
      if (units && !units.includes(name)) continue;
      const failures = resultOf(print(program)) === RESULTS[name] ? [] : ['it prints other text than z8lua'];
      items.push({ id: name, passed: failures.length ? 0 : 1, total: 1, failures });
    }
    return { check: this.id, unit: 'program', items };
  },
};

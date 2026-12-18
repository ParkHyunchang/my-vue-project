"use strict";
// Trusted function copied from the reviewed company/tool.html template; never from a job.
// prettier-ignore
function compute(spec,input){
  const {kind,items}=spec;
  if(kind==="checklist")return input.filter(Boolean).length;
  if(kind==="search")return items.filter(pair=>pair.join(" ").toLowerCase().includes(input.trim().toLowerCase())).length;
  if(kind==="calculator"){
    function calculate(expr){
      if(typeof expr==="number")return expr;
      if(typeof expr==="string")return input[Number(expr.slice(1))];
      const [op,left,right]=expr,a=calculate(left),b=calculate(right);
      const n=({"+":()=>a+b,"-":()=>a-b,"*":()=>a*b,"/":()=>a/b,min:()=>Math.min(a,b),max:()=>Math.max(a,b),pow:()=>Math.pow(a,b)})[op]();
      if(!Number.isFinite(n)||Math.abs(n)>1e15)throw Error();
      return n;
    }
    return calculate(spec.formula);
  }
  if(kind!=="text")throw Error();
  return items.reduce((v,op)=>{
    switch(op){
      case "trim":return v.trim();
      case "lower":return v.toLowerCase();
      case "upper":return v.toUpperCase();
      case "unique":return [...new Set(v.split("\n"))].join("\n");
      case "sort":return v.split("\n").sort().join("\n");
      case "compact":return v.trim().replace(/\s+/gu," ");
      case "removeSpaces":return v.replace(/\s+/gu,"");
      case "reverse":return [...v].reverse().join("");
      case "chars":return String([...v].length);
      case "words":return String(v.trim()?v.trim().split(/\s+/u).length:0);
      case "lines":return String(v?v.split("\n").length:0);
      default:throw Error();
    }
  },input);
}
module.exports = { compute };

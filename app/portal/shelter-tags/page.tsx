"use client";
import {useEffect,useMemo,useState} from "react";
import type { ShelterPickupDetails } from "@/lib/shelter-pickup-contact";

type TagRequest={pickup?:ShelterPickupDetails|null;listing_resolved?:boolean;withdrawn_by_rescue?:boolean;approval_withdrawn?:boolean;id:string;animal_id:string;status:string;created_at:string;updated_at:string|null;message:string|null;availability?:string|null;contact_name?:string|null;contact_email?:string|null;contact_phone?:string|null;transfer_completed_at:string|null;placed_with_another_rescue:boolean;animal_name:string;species:string|null;breed_or_type:string|null;urgency:string|null;public_share_enabled:boolean;outcome_status:string|null;shelter_name:string;shelter_city:string|null;shelter_state:string|null};
const C={navy:"#1E3A5F",coral:"#E85C56",red:"#B9362B",mint:"#DCF0E8",muted:"#4A5D75",border:"#DCE4EC",white:"#FFFFFF"};
const pendingStatuses=new Set(["new","reviewing","contacted"]),approvedStatuses=new Set(["accepted"]);

export default function ShelterTagsPage(){
 const [requests,setRequests]=useState<TagRequest[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[workingId,setWorkingId]=useState("");
 const [withdrawId,setWithdrawId]=useState("");
 const [linkedId,setLinkedId]=useState("");
 const [view,setView]=useState<"pending"|"approved"|"history">("pending");
 const [historySearch,setHistorySearch]=useState("");
 const [historyFrom,setHistoryFrom]=useState(""),[historyTo,setHistoryTo]=useState("");
 const [historyKind,setHistoryKind]=useState<"all"|"transferred"|"placed_elsewhere"|"closed">("all");
 useEffect(()=>{
  const params=new URLSearchParams(window.location.search);
  const requestedView=params.get("view");
  const requestedId=params.get("request");
  if(requestedView==="pending"||requestedView==="approved"||requestedView==="history")setView(requestedView);
  fetch("/api/rescue/shelter-tags",{cache:"no-store"}).then(async response=>{
   if(response.status===401&&requestedId&&/^[0-9a-f-]{36}$/i.test(requestedId)){
    const next=`/portal/shelter-tags?request=${requestedId}`;
    window.location.replace(`/login?portal=organization&next=${encodeURIComponent(next)}`);
    return;
   }
   const data=await response.json();
   if(!response.ok)throw new Error(data.error??"Shelter tag requests could not be loaded.");
   const records:TagRequest[]=Array.isArray(data.requests)?data.requests:[];
   setRequests(records);
   if(requestedId){
    const linked=records.find(record=>record.id===requestedId);
    if(!linked){setError("This tag request is unavailable for the signed-in rescue.");return;}
    setLinkedId(linked.id);
    setView(linked.transfer_completed_at?"history":approvedStatuses.has(linked.status)?"approved":pendingStatuses.has(linked.status)?"pending":"history");
   }
  }).catch(reason=>setError(reason instanceof Error?reason.message:"Shelter tag requests could not be loaded.")).finally(()=>setLoading(false));
 },[]);
 const groups=useMemo(()=>({pending:requests.filter(r=>!r.transfer_completed_at&&pendingStatuses.has(r.status)),approved:requests.filter(r=>!r.transfer_completed_at&&approvedStatuses.has(r.status)),history:requests.filter(r=>Boolean(r.transfer_completed_at)||(!pendingStatuses.has(r.status)&&!approvedStatuses.has(r.status)))}),[requests]);
 const visible=useMemo(()=>{const items=linkedId?groups[view].filter(item=>item.id===linkedId):groups[view];if(view!=="history")return items;const query=historySearch.trim().toLowerCase();return items.filter(item=>(historyKind==="all"||(historyKind==="transferred"&&Boolean(item.transfer_completed_at))||(historyKind==="placed_elsewhere"&&item.placed_with_another_rescue)||(historyKind==="closed"&&!item.transfer_completed_at&&!item.placed_with_another_rescue))&&(!query||[item.animal_name,item.shelter_name,item.shelter_city,item.shelter_state,item.species,item.breed_or_type].some(value=>value?.toLowerCase().includes(query)))&&inDateRange(item.transfer_completed_at||item.updated_at||item.created_at,historyFrom,historyTo))},[groups,view,linkedId,historySearch,historyFrom,historyTo,historyKind]);
 async function completeTransfer(offerId:string){
  if(!window.confirm("Only confirm after the animal has physically transferred into your rescue's care. This creates a permanent custody record and removes the shelter's public urgent listing."))return;
  setWorkingId(offerId);setError("");
  try{const response=await fetch("/api/rescue/shelter-tags",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({offerId,confirmed:true})});const data=await response.json();if(!response.ok)throw new Error(data.error??"The transfer could not be completed.");setRequests(current=>current.map(item=>item.id===offerId?{...item,transfer_completed_at:data.transfer?.completed_at??new Date().toISOString(),public_share_enabled:false}:item));setView("history")}catch(reason){setError(reason instanceof Error?reason.message:"The transfer could not be completed.")}finally{setWorkingId("")}
 }
 async function withdrawRequest(offerId:string){
  setWorkingId(offerId);setError("");
  try{
   const response=await fetch("/api/rescue/shelter-tags",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({offerId,action:"withdraw"})});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error??"The request could not be withdrawn.");
   setRequests(current=>current.map(item=>item.id===offerId?{...item,status:"closed",withdrawn_by_rescue:true,updated_at:new Date().toISOString()}:item));
   setWithdrawId("");setView("history");
  }catch(reason){setError(reason instanceof Error?reason.message:"The request could not be withdrawn.")}
  finally{setWorkingId("")}
 }
 function exportHistory(){
  const rows=[["Record type","Offer ID","Animal","Shelter","Location","Species","Breed or type","Status","Requested","Transferred","Message"],...visible.map(item=>[item.transfer_completed_at?"Completed transfer":"Closed tag request",item.id,item.animal_name,item.shelter_name,[item.shelter_city,item.shelter_state].filter(Boolean).join(", "),item.species||"",item.breed_or_type||"",item.transfer_completed_at?"Transferred":item.placed_with_another_rescue?"Placed with another rescue":item.listing_resolved?"Listing resolved":item.withdrawn_by_rescue?"Withdrawn by rescue":statusLabel(item.status),item.created_at,item.transfer_completed_at||"",item.message||""])];
  const csv=rows.map(row=>row.map(csvCell).join(",")).join("\r\n");const url=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));const link=document.createElement("a");link.href=url;link.download=`pack-of-five-rescue-transfer-history-${new Date().toISOString().slice(0,10)}.csv`;document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
 }
 return <section style={{maxWidth:980}}>
  <p style={eyebrow}>SHELTER TAGS</p><div style={headingRow}><div><h1 style={heading}>Tag Requests &amp; Transfers</h1><p style={intro}>Track shelter animals your rescue has offered to tag without adding them to Animals in Our Care before approval and formal transfer.</p></div><a href="/urgent-animals" style={primaryButton}>Find Urgent Shelter Animals</a></div>
  <div style={notice}><strong>The shelter remains the source of record.</strong> Approval means the shelter intends to move forward; it does not itself transfer custody. Move the animal into Animals in Our Care only after the transfer is completed.</div>
  <div style={statusGrid}><StatusCard active={view==="pending"} count={groups.pending.length} title="Pending Shelter Approval" onClick={()=>{setLinkedId("");setView("pending")}}/><StatusCard active={view==="approved"} count={groups.approved.length} title="Approved for Transfer" onClick={()=>{setLinkedId("");setView("approved")}}/><StatusCard active={view==="history"} count={groups.history.length} title="Transfer History" onClick={()=>{setLinkedId("");setView("history")}}/></div>
  {linkedId?<button type="button" style={secondaryButton} onClick={()=>setLinkedId("")}>Show all requests in this queue</button>:null}
  {view==="history"?<div style={historyTools}><label htmlFor="transfer-history-search" style={searchLabel}>Search transfer history</label><input id="transfer-history-search" type="search" value={historySearch} onChange={event=>setHistorySearch(event.target.value)} placeholder="Animal, shelter, location, species, or breed" style={searchInput}/><div style={kindFilters}>{([['all','All history'],['transferred','Completed transfers'],['placed_elsewhere','Placed with another rescue'],['closed','Declined or closed']] as const).map(([key,text])=><button key={key} type="button" onClick={()=>setHistoryKind(key)} style={{...kindButton,...(historyKind===key?activeKind:{})}}>{text}</button>)}</div><div style={dateFilters}><label style={dateLabel}>From<input type="date" value={historyFrom} max={historyTo||undefined} onChange={event=>setHistoryFrom(event.target.value)} style={dateInput}/></label><label style={dateLabel}>Through<input type="date" value={historyTo} min={historyFrom||undefined} onChange={event=>setHistoryTo(event.target.value)} style={dateInput}/></label>{historyFrom||historyTo?<button type="button" onClick={()=>{setHistoryFrom("");setHistoryTo("")}} style={clearDates}>Clear dates</button>:null}</div><div style={historyFooter}><p style={resultCount}>Showing {visible.length} of {groups.history.length} historical records</p><button type="button" disabled={visible.length===0} onClick={exportHistory} style={{...exportButton,opacity:visible.length===0?.55:1}}>Export Matching History (CSV)</button></div></div>:null}
  {loading?<div style={emptyState}>Loading shelter tag requests…</div>:null}{error?<div role="alert" style={errorBox}>{error}</div>:null}
  {!loading&&!error&&visible.length===0?<div style={emptyState}><strong style={{display:"block",marginBottom:6}}>{view==="history"&&historySearch.trim()?"No historical records match that search.":`No ${view==="pending"?"pending tag requests":view==="approved"?"approved transfers":"tag history"} yet.`}</strong>{view==="pending"?"Tag requests submitted by your rescue will appear here while the shelter reviews them.":view==="approved"?"Shelter-approved tag requests will remain here until the transfer is completed.":historySearch.trim()?"Try the animal name, shelter name, city, species, or breed.":"Declined and closed requests will be retained here for your records."}</div>:null}
  <div style={list}>{!loading?visible.map(request=><RequestCard key={request.id} request={request} working={workingId===request.id} onComplete={()=>completeTransfer(request.id)}
    confirmingWithdrawal={withdrawId===request.id}
    onWithdraw={()=>setWithdrawId(request.id)}
    onCancelWithdrawal={()=>setWithdrawId("")}
    onConfirmWithdrawal={()=>withdrawRequest(request.id)}/>):null}</div>
 </section>
}
function StatusCard({active,count,title,onClick}:{active:boolean;count:number;title:string;onClick:()=>void}){return <button type="button" onClick={onClick} style={{...statusCard,borderColor:active?C.coral:C.border,background:active?"#FFF5F2":C.white}}><span style={statusCount}>{count}</span><span style={statusTitle}>{title}</span></button>}
function RequestCard({request:r,working,onComplete,confirmingWithdrawal,onWithdraw,onCancelWithdrawal,onConfirmWithdrawal}:{
 request:TagRequest;working:boolean;onComplete:()=>void;confirmingWithdrawal:boolean;
 onWithdraw:()=>void;onCancelWithdrawal:()=>void;onConfirmWithdrawal:()=>void
}){const publicProfileAvailable=r.public_share_enabled&&!r.outcome_status;const completed=Boolean(r.transfer_completed_at);const placedElsewhere=r.placed_with_another_rescue===true;return <article style={requestCard}><div style={requestHead}><div><h2 style={requestTitle}>{r.animal_name}</h2><p style={meta}>{[r.species,r.breed_or_type].filter(Boolean).join(" · ")||"Animal details pending"}</p></div><span style={badge}>{completed?"Transfer Completed":placedElsewhere?"Placed with Another Rescue":r.listing_resolved?"Listing resolved":r.withdrawn_by_rescue?"Withdrawn by rescue":r.approval_withdrawn?"Approval withdrawn — back under review":statusLabel(r.status)}</span></div><p style={shelterName}>{r.shelter_name}</p><p style={meta}>{[r.shelter_city,r.shelter_state].filter(Boolean).join(", ")}</p><p style={meta}>Requested {new Date(r.created_at).toLocaleDateString()}</p>{completed?<p style={meta}>Transferred {new Date(r.transfer_completed_at!).toLocaleDateString()}</p>:null}{placedElsewhere?<p style={placementNotice}>The shelter completed this animal’s transfer with another rescue. Your request is retained here for your records.</p>:null}{r.message?<p style={message}>{r.message}</p>:null}<div style={actions}>{completed?<><a href={`/portal/shelter-tags/transfers/${encodeURIComponent(r.id)}`} style={primaryButton}>Open Transfer Record</a><a href={`/animals/${encodeURIComponent(r.animal_id)}`} style={secondaryButton}>Open Animal Record</a></>:null}{publicProfileAvailable?<a href={`/pet/${encodeURIComponent(r.animal_id)}?returnTo=${encodeURIComponent("/portal/shelter-tags")}`} style={secondaryButton}>View Shelter Listing</a>:!completed&&!placedElsewhere?<span style={unavailable}>The public shelter listing is no longer active.</span>:null}</div>{!completed&&r.status==="accepted"?<section aria-label="Pickup and transfer" style={placementNotice}>
  <h3 style={{margin:"0 0 8px"}}>Pickup and transfer</h3>
  <p style={meta}><strong>Proposed pickup:</strong> {r.availability || "Coordinate with the shelter"}</p>
  <p style={meta}><strong>Rescue contact:</strong> {r.contact_name || "Not recorded"}</p>
  {r.contact_email?<p style={meta}><a href={`mailto:${r.contact_email}`}>{r.contact_email}</a></p>:null}
  {r.contact_phone?<p style={meta}><a href={`tel:${r.contact_phone}`}>{r.contact_phone}</a></p>:null}
  {r.pickup?.instructions?<p style={{...meta,whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}><strong>Shelter pickup instructions:</strong> {r.pickup.instructions}</p>:null}
  {r.pickup?.email?<p style={{...meta,overflowWrap:"anywhere"}}><strong>Shelter pickup contact:</strong> {r.pickup.email}</p>:null}
  {r.pickup?.bookingUrl||r.pickup?.emailHref?<div style={actions}>
    {r.pickup.bookingUrl?<a href={r.pickup.bookingUrl} target="_blank" rel="noopener noreferrer" style={primaryButton}>Book pickup</a>:null}
    {r.pickup.emailHref?<a href={r.pickup.emailHref} style={secondaryButton}>Email shelter about pickup</a>:null}
  </div>:null}
  <p style={transferHelp}>Confirm after the animal is physically in your rescue’s care. This moves the animal into Animals in Our Care and removes the public urgent listing.</p>
  <button type="button" disabled={working||confirmingWithdrawal} onClick={onComplete} style={confirmButton}>{working?"Completing Transfer…":"Confirm Animal Received"}</button>
</section>:null}
 {!completed&&(pendingStatuses.has(r.status)||approvedStatuses.has(r.status))?<div style={actions}>
 {confirmingWithdrawal?<section aria-label="Confirm tag withdrawal" style={placementNotice}>
  <p>Withdrawing ends this tag request. The shelter keeps custody, and you’ll need to submit a new request if plans change.</p>
  <div style={actions}>
   <button type="button" disabled={working} onClick={onCancelWithdrawal} style={secondaryButton}>Keep request</button>
   <button type="button" disabled={working} onClick={onConfirmWithdrawal} style={confirmButton}>{working?"Withdrawing…":"Confirm withdrawal"}</button>
  </div>
 </section>:<button type="button" disabled={working} onClick={onWithdraw} style={secondaryButton}>Withdraw tag request</button>}
 </div>:null}</article>}
function statusLabel(status:string){return ({new:"Sent",reviewing:"Under Review",contacted:"Shelter Contacted Rescue",accepted:"Approved",declined:"Declined",closed:"Closed"} as Record<string,string>)[status]??status.replaceAll("_"," ")}
function csvCell(value:string){const safe=/^[=+\-@]/.test(value)?`'${value}`:value;return `"${safe.replaceAll('"','""')}"`}
function inDateRange(value:string|null,from:string,to:string){if(!from&&!to)return true;if(!value)return false;const day=value.slice(0,10);return(!from||day>=from)&&(!to||day<=to)}
const eyebrow:React.CSSProperties={margin:"0 0 7px",color:C.coral,fontSize:12,fontWeight:900,letterSpacing:".09em"},headingRow:React.CSSProperties={display:"flex",justifyContent:"space-between",alignItems:"flex-end",gap:18,flexWrap:"wrap"},heading:React.CSSProperties={margin:"0 0 8px",color:C.navy,fontSize:"clamp(30px, 5vw, 46px)"},intro:React.CSSProperties={margin:0,color:C.muted,maxWidth:720,lineHeight:1.55,fontSize:16},primaryButton:React.CSSProperties={display:"inline-block",padding:"10px 13px",background:C.navy,color:C.white,textDecoration:"none",borderRadius:7,fontWeight:850},notice:React.CSSProperties={marginTop:24,padding:18,background:C.mint,border:`1px solid ${C.border}`,color:C.navy,lineHeight:1.55},statusGrid:React.CSSProperties={display:"grid",gridTemplateColumns:"repeat(auto-fit, minmax(min(100%, 210px), 1fr))",gap:12,marginTop:22},statusCard:React.CSSProperties={padding:17,border:"2px solid",borderRadius:9,textAlign:"left",cursor:"pointer"},statusCount:React.CSSProperties={display:"block",color:C.navy,fontSize:30,fontWeight:900},statusTitle:React.CSSProperties={display:"block",marginTop:5,color:C.navy,fontSize:15,fontWeight:850},emptyState:React.CSSProperties={marginTop:18,padding:20,background:C.white,border:`1px dashed ${C.border}`,color:C.muted,lineHeight:1.55},errorBox:React.CSSProperties={marginTop:18,padding:18,background:"#FFF0ED",border:"1px solid #E7B6AF",color:C.red},list:React.CSSProperties={display:"grid",gap:12,marginTop:18},requestCard:React.CSSProperties={padding:18,background:C.white,border:`1px solid ${C.border}`,borderLeft:`5px solid ${C.coral}`,borderRadius:9},requestHead:React.CSSProperties={display:"flex",justifyContent:"space-between",alignItems:"start",gap:12,flexWrap:"wrap"},requestTitle:React.CSSProperties={margin:0,color:C.navy,fontSize:21},meta:React.CSSProperties={margin:"4px 0",color:C.muted,fontSize:13},shelterName:React.CSSProperties={margin:"13px 0 0",color:C.navy,fontWeight:850},badge:React.CSSProperties={padding:"5px 9px",borderRadius:999,background:"#FFE7DE",color:C.red,fontSize:11,fontWeight:900},message:React.CSSProperties={margin:"12px 0 0",padding:12,background:"#F7F8FA",color:C.muted,lineHeight:1.5,whiteSpace:"pre-wrap"},actions:React.CSSProperties={marginTop:14,display:"flex",gap:9,flexWrap:"wrap"},unavailable:React.CSSProperties={color:C.muted,fontSize:13,fontStyle:"italic"};
const confirmButton:React.CSSProperties={padding:"10px 13px",background:C.coral,color:C.white,border:0,borderRadius:7,fontWeight:850,cursor:"pointer"},secondaryButton:React.CSSProperties={display:"inline-block",padding:"9px 12px",background:C.white,color:C.navy,border:`1px solid ${C.navy}`,textDecoration:"none",borderRadius:7,fontWeight:850},transferHelp:React.CSSProperties={margin:"11px 0 0",color:C.muted,fontSize:12,lineHeight:1.45};
const placementNotice:React.CSSProperties={margin:"12px 0 0",padding:12,background:C.mint,color:C.navy,lineHeight:1.5,fontSize:13};
const historyTools:React.CSSProperties={marginTop:18,padding:16,background:"#F7F8FA",border:`1px solid ${C.border}`};
const searchLabel:React.CSSProperties={display:"block",marginBottom:7,color:C.navy,fontWeight:850};
const searchInput:React.CSSProperties={width:"100%",padding:"12px 13px",border:`1px solid ${C.border}`,borderRadius:7,color:C.navy,fontSize:16};
const resultCount:React.CSSProperties={margin:"8px 0 0",color:C.muted,fontSize:12};
const historyFooter:React.CSSProperties={display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginTop:10};
const exportButton:React.CSSProperties={padding:"9px 12px",border:0,background:C.navy,color:C.white,fontWeight:850,cursor:"pointer"};
const dateFilters:React.CSSProperties={display:"flex",alignItems:"flex-end",gap:10,flexWrap:"wrap",marginTop:12};
const dateLabel:React.CSSProperties={display:"grid",gap:5,color:C.navy,fontSize:12,fontWeight:800};
const dateInput:React.CSSProperties={padding:"9px 10px",border:`1px solid ${C.border}`,color:C.navy,font:"inherit"};
const clearDates:React.CSSProperties={padding:"10px 12px",border:`1px solid ${C.border}`,background:C.white,color:C.navy,fontWeight:750,cursor:"pointer"};
const kindFilters:React.CSSProperties={display:"flex",gap:7,flexWrap:"wrap",marginTop:12};
const kindButton:React.CSSProperties={padding:"8px 10px",border:`1px solid ${C.border}`,background:C.white,color:C.navy,fontWeight:750,cursor:"pointer"};
const activeKind:React.CSSProperties={background:C.navy,color:C.white,borderColor:C.navy};

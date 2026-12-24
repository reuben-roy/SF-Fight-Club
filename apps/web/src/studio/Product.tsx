import { useId } from "react";

function ScriptCard() {
  return <g>
    {[[88, 95, "木", "tree"], [87, 198, "木", "tree"], [203, 148, "木", "tree"]].map(([x,y,han,label],i) => (
      <g key={i} transform={"translate(" + x + " " + y + ")"}>
        <rect x="-41" y="-46" width="81" height="91" rx="8" fill="#292739" stroke="#aba2a0" />
        <text y="13" textAnchor="middle" fontSize="56" fill="#fff4d8" fontFamily="serif">{han}</text>
        <text y="34" textAnchor="middle" className="ill-type">{label}</text>
      </g>
    ))}
    <path d="M262 148h39m-10 -11 11 11-11 11" fill="none" stroke="currentColor" strokeWidth="4" />
    <g className="ill-pop">
      <rect x="324" y="59" width="169" height="179" rx="12" fill="#fff4d8"/>
      <path d="M408 60v178m-84-89h168" stroke="#d6c4aa" strokeDasharray="4 6" />
      <text x="408" y="181" textAnchor="middle" fontSize="116" fontWeight="700" fill="#282133" fontFamily="serif">森</text>
      <text x="408" y="221" textAnchor="middle" className="ill-type" fill="#6c3928">forest</text>
    </g>
  </g>;
}
function StudioTracks() {
  return <g>
    {["LEAD","BASS","TAKE 03"].map((title, row) => <g key={title} transform={"translate(25 " + (ROW * row + 57) + ")"}>
      <text className="ill-type" x="0" y="30">{title}</text>
      <rect x="90" width="381" height="48" rx="5" fill={["#ff986e", "#a4dcff", "#edcb8f"][row]}/>
      {Array.from({ length: 91 }, (_, i) => {
        const height = 3 + Math.abs(Math.sin((i + 18 * row) / 11) * Math.cos(i * 2.78 + row / 2)) * 34;
        return <rect key={i} x={98 + i*4.02} y={(48 - height) / 2} width="2.5" height={height} rx="1" fill="#211c30"/>;
      })}
    </g>)}
    <path d="M115 34h380" stroke="#ada999" strokeDasharray="2 14" strokeWidth="8" />
    <g className="ill-seek"><path d="M108 21h20l-10 11Z" fill="white"/><path d="M118 31v222" stroke="white" strokeWidth="2"/></g>
  </g>;
}
const ROW = 66;
function Drawing({ zoom, clip }: { zoom: boolean; clip: string }) {
  return <g>
    <clipPath id={clip}><rect x="20" y="15" width="490" height="262" rx="11" /></clipPath>
    <g clipPath={"url(#" + clip + ")"}>
      <g className={zoom ? "ill-zoom" : ""}>
        <g stroke="#eee5d8" fill="none">
          <path d="M70 37h380v212H70zM77 44h366v198H77zM70 37l-15-14m395 14 15-14M70 25h380M57 37v211m-8-205 15-15m-15 227 15-15" strokeWidth="1.5"/>
          <path d="M238 43v95h-27m-52 0H77M268 43v88m0 53v57m75-198v56h98m-109 91h109m-173 0h22" strokeWidth="4"/>
          <path d="M159 138v52a52 52 0 0 0 52-52m57-7h53a53 53 0 0 1-53 53m22 6v-42a42 42 0 0 1 42 42M100 59h98v65h-98zM110 65h30v17h-30zM151 65h30v17h-30zM360 135h58v38h-58zM356 56h72v23h-72z" />
          {Array.from({length:12}, (_,i) => <path key={i} d={"M" + (94+i*9) + " 207v26"} />)}
        </g>
        <g className={zoom ? "" : "ill-slide"} fill="none" stroke="currentColor">
          <rect x="111" y="236" width="60" height="21" strokeWidth="3" fill="#222" />
          <path d="M111 249v-60a60 60 0 0 1 60 60" strokeWidth="3" />
          <path d="M105 270h74m-65-6-9 6 9 6m55-12 10 6-10 6" strokeWidth="2"/>
        </g>
      </g>
    </g>
    {zoom && <g transform="translate(206 181)" fill="none" stroke="currentColor" strokeWidth="6">
      <circle r="59"/><path d="m42 42 48 48m-110-90h40M0-20v40" strokeLinecap="round"/>
    </g>}
  </g>;
}
function Editor() {
  return <g>
    <rect x="21" y="24" width="488" height="245" rx="8" fill="#1b1928" stroke="#bfb1ac"/>
    <path d="M21 62h488M263 62v206" stroke="#bfb1ac"/>
    {[0,1,2].map((i) => <circle key={i} cx={44+i*16} cy="43" r="4" fill={["#ff7451","#f4d58d","#a4dcff"][i]}/>)}
    <text className="ill-type" x="240" y="48" textAnchor="middle">Release notes</text>
    <text className="ill-type" x="43" y="95">DRAFT</text>
    <text className="ill-type" x="281" y="95">PREVIEW</text>
    <g stroke="#e9e3d7" strokeWidth="5" strokeLinecap="round">
      <path d="M45 119h164m-164 20h184m-184 20h144m-144 20h154m-154 20h81"/>
      <path className="ill-write" d="M285 119h116m-116 20h177m-177 20h91" />
    </g>
    <rect x="38" y="149" width="171" height="38" fill="currentColor" opacity=".42" />
    <rect x="279" y="189" width="110" height="36" rx="6" fill="currentColor" />
    <text x="334" y="212" textAnchor="middle" className="ill-type" fill="#181421">Tighten</text>
  </g>;
}
function Switchboard() {
  return <g>
    <g fill="none" stroke="#fff1cd" strokeWidth="2">
      <path d="M81 146h335m-150 0c64 0 37-90 95-90h55m-150 90c64 0 37 90 95 90h55" opacity=".4"/>
      <path d="M81 146h185c64 0 37 90 95 90h55" stroke="currentColor" strokeWidth="5" className="ill-flow"/>
    </g>
    <g fill="#282238" stroke="#f9edd4" strokeWidth="1.5">
      <rect x="20" y="117" width="101" height="58" rx="8"/>
      <rect x="187" y="102" width="102" height="88" rx="8" stroke="currentColor"/>
      {[56,146,236].map((y,i) => <rect key={y} x="390" y={y-27} width="120" height="54" rx="27" stroke={i === 2 ? "currentColor" : "#ff8562"}/>)}
    </g>
    <g className="ill-type" textAnchor="middle">
      <text x="70" y="151">APP</text><text x="238" y="151">ROUTER</text>
      <text x="450" y="61" fill="#ff9369">OFFLINE</text><text x="450" y="151" fill="#ff9369">AT LIMIT</text>
      <text x="450" y="241" fill="#a6efce">READY</text>
    </g>
  </g>;
}

export function Product({ id }: { id: string }) {
  const clip = "plan-" + useId().replace(/[^a-zA-Z0-9]/g, "");
  return <svg className="fn-ill" viewBox="0 0 530 290" role="img" aria-label="Illustration of the product concept">
    <defs><pattern id={clip + "-grid"} patternUnits="userSpaceOnUse" width="19" height="19">
      <path d="M0 19V0h19" fill="none" stroke="currentColor" strokeOpacity=".22" />
    </pattern></defs>
    <rect width="530" height="290" fill="#151524" rx="14"/>
    <rect width="530" height="290" fill={"url(#" + clip + "-grid)"} rx="14"/>
    {id === "kanly" ? <ScriptCard/> : id === "device" ? <StudioTracks/> :
      id === "archlang" || id === "pryzmera" ? <Drawing zoom={id === "pryzmera"} clip={clip}/> :
      id === "draftmux" ? <Editor/> : id === "gomodel" ? <Switchboard/> :
      <text x="265" y="170" className="ill-mark" textAnchor="middle">SF</text>}
  </svg>;
}

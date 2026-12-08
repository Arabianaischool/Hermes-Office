import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, OrbitControls, useGLTF } from '@react-three/drei'
import { Suspense, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsType } from 'three-stdlib'
import type { CameraMode, Employee } from './types'

const oak = '#b98b61', white = '#f3f0e8', black = '#202728', green = '#54725d'
const deskSpots: [number, number][] = [[-7.7,-4.1],[-4.45,-4.1],[-1.25,-4.1],[-7.7,-.75],[-4.45,-.75],[-1.25,-.75],[-7.7,2.7],[-4.45,2.7],[-1.25,2.7]]
const cameraTargets: Record<Exclude<CameraMode,'employee'>, {pos: [number,number,number], target: [number,number,number], zoom: number}> = {
  office: { pos: [16,18,22], target: [0,0,0], zoom: 49 },
  top: { pos: [0,28,0.01], target: [0,0,0], zoom: 47 },
  meeting: { pos: [12,10,10], target: [5.8,0,-2.3], zoom: 75 },
  lounge: { pos: [12,9,14], target: [5.5,0,3.6], zoom: 74 },
  free: { pos: [16,18,22], target: [0,0,0], zoom: 49 },
}

function Model({url, at, height, rotation=0, onClick}: {url:string;at:[number,number,number];height:number;rotation?:number;onClick?:()=>void}) {
  const gltf = useGLTF(url)
  const object = useMemo(() => {
    const clone = gltf.scene.clone(true)
    clone.traverse(child => { if ((child as THREE.Mesh).isMesh) { child.castShadow = true; child.receiveShadow = true } })
    const box = new THREE.Box3().setFromObject(clone)
    const size = box.getSize(new THREE.Vector3())
    const scale = height / Math.max(size.y, .001)
    clone.scale.setScalar(scale)
    clone.position.y = -box.min.y * scale
    return clone
  }, [gltf.scene,height])
  return <group position={at} rotation-y={rotation} onClick={onClick}><primitive object={object}/></group>
}
function Box({at,size,color,metalness=0,roughness=.8,opacity=1}: {at:[number,number,number];size:[number,number,number];color:string;metalness?:number;roughness?:number;opacity?:number}) {
  return <mesh position={at} castShadow receiveShadow><boxGeometry args={size}/><meshStandardMaterial color={color} metalness={metalness} roughness={roughness} transparent={opacity<1} opacity={opacity}/></mesh>
}
function Floor() {
  const texture = useMemo(() => {
    const c=document.createElement('canvas'); c.width=512; c.height=512
    const x=c.getContext('2d')!; x.fillStyle='#c8ab87'; x.fillRect(0,0,512,512)
    for(let row=0;row<16;row++) for(let col=0;col<4;col++) {
      const y=row*32, left=col*128+(row%2)*64-64
      x.fillStyle=['#c9ad89','#c5a783','#cdb18e','#c5a984'][(row*7+col*3)%4]; x.fillRect(left+1,y+1,126,30)
      x.strokeStyle='rgba(91,61,38,.065)'; x.strokeRect(left+1,y+1,126,30)
      for(let j=0;j<7;j++){x.strokeStyle='rgba(102,64,34,.035)';x.beginPath();x.moveTo(left+8,y+4+j*3.5);x.lineTo(left+116,y+4+j*3.5);x.stroke()}
    }
    const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(3,2);t.anisotropy=8;return t
  },[])
  return <><mesh rotation-x={-Math.PI/2} receiveShadow><planeGeometry args={[23,15]}/><meshStandardMaterial map={texture} roughness={.92}/></mesh><Box at={[0,-.21,0]} size={[23,.4,15]} color="#403b35"/></>
}
function Plant({x,z,s=1}: {x:number;z:number;s?:number}) {
  return <group position={[x,0,z]} scale={s}><mesh position={[0,.22,0]} castShadow><cylinderGeometry args={[.24,.18,.44,12]}/><meshStandardMaterial color="#565956" roughness={.85}/></mesh><mesh position={[0,.63,0]} castShadow><cylinderGeometry args={[.035,.05,.55,8]}/><meshStandardMaterial color="#56694f"/></mesh>{Array.from({length:9},(_,i)=>{const a=i*2.399;return <mesh key={i} position={[Math.cos(a)*.19,.68+(i%3)*.11,Math.sin(a)*.19]} rotation={[.35,0,a]} castShadow><sphereGeometry args={[.19,7,5]}/><meshStandardMaterial color={i%2?'#527453':'#688a63'} roughness={.9}/></mesh>})}</group>
}
function Shell() {
  return <>
    <Floor/>
    <Box at={[0,1.65,-7.45]} size={[23,3.3,.22]} color={white}/>
    <Box at={[-11.45,1.65,0]} size={[.22,3.3,15]} color={white}/>
    <Box at={[11.45,1.65,0]} size={[.22,3.3,15]} color={white}/>
    <Box at={[0,3.35,-7.45]} size={[23,.15,.4]} color={black}/>
    <Box at={[-11.45,3.35,0]} size={[.4,.15,15]} color={black}/>
    <Box at={[11.45,3.35,0]} size={[.4,.15,15]} color={black}/>
    {[-8,-5,-2,1,4,7].map(x=><group key={x}><Box at={[x,1.77,-7.34]} size={[.09,2.75,.08]} color={black}/><Box at={[x+1.45,1.8,-7.33]} size={[2.76,2.6,.025]} color="#bdd5d3" opacity={.24}/></group>)}
    <Box at={[0,2.9,-7.32]} size={[22,.08,.08]} color={black}/>
    {[-4.8,0,4.8].map(z=><group key={z}><Box at={[-11.32,1.75,z]} size={[.08,2.7,.08]} color={black}/><Box at={[-11.3,1.7,z+2.3]} size={[.025,2.5,4.5]} color="#bdcfca" opacity={.2}/></group>)}
    <Box at={[-11.32,2.9,0]} size={[.08,.08,14.5]} color={black}/>
    <Box at={[2.2,.07,-.5]} size={[.06,.13,13.6]} color="#b0a594"/>
    <Box at={[2.2,1.45,-4.65]} size={[.06,2.9,5.15]} color="#acc9c5" opacity={.2}/>
    <Box at={[2.2,1.45,1.9]} size={[.06,2.9,4.1]} color="#acc9c5" opacity={.2}/>
    <Box at={[2.2,2.9,-.5]} size={[.1,.1,13.6]} color={black}/>
    <Box at={[2.2,1.45,-4.65]} size={[.1,2.9,.1]} color={black}/><Box at={[2.2,1.45,1.9]} size={[.1,2.9,.1]} color={black}/>
    <Box at={[5.7,1.45,.3]} size={[7.45,2.9,.07]} color="#acc9c5" opacity={.2}/><Box at={[5.7,2.9,.3]} size={[7.45,.1,.12]} color={black}/>
    <Box at={[5.7,.06,.3]} size={[7.45,.08,.12]} color={black}/>
    {[2.2,5.7,9.4].map(x=><Box key={x} at={[x,1.45,.3]} size={[.09,2.9,.09]} color={black}/>)}
    <Box at={[5.55,.015,-2.8]} size={[6.3,.025,7.15]} color="#777e6b" opacity={.78}/>
    <Box at={[6,.025,3.75]} size={[6.7,.03,5.2]} color="#e1d7c5"/>
    <Plant x={-10.1} z={-6.3} s={1.25}/><Plant x={1.2} z={-6.3}/><Plant x={-10} z={5.8}/><Plant x={1.15} z={5.6}/><Plant x={10} z={-6.25} s={1.1}/><Plant x={9.8} z={5.8} s={1.2}/>
  </>
}
function Workstation({x,z,index}: {x:number;z:number;index:number}) {
  return <group position={[x,0,z]}>
    <Model url="/models/desk.glb" at={[0,0,0]} height={.78} rotation={Math.PI}/>
    <Model url="/models/chair.glb" at={[0,0,.95]} height={.87}/>
    <Box at={[0,.82,-.15]} size={[.58,.37,.035]} color="#263039" metalness={.3}/>
    <Box at={[0,.82,-.124]} size={[.52,.3,.005]} color={index%2?'#aec2c1':'#b5c8d1'} roughness={.3}/>
    <Box at={[0,.62,-.13]} size={[.04,.15,.04]} color="#343a3e"/>
    <Box at={[0,.58,-.13]} size={[.32,.018,.18]} color="#343a3e"/>
    <Box at={[.4,.79,.2]} size={[.13,.08,.13]} color="#e8e1d3"/>
  </group>
}
function MeetingRoom() {
  return <group>
    <Box at={[5.8,.73,-2.8]} size={[4.5,.11,1.55]} color="#b6936c"/>
    {[-1.8,1.8].map(x=>[-.65,.65].map(z=><Box key={`${x},${z}`} at={[5.8+x,.36,-2.8+z]} size={[.12,.72,.12]} color="#363a37"/>))}
    {[-1.55,-.5,.55,1.6].map((dx,i)=><group key={i}><Model url="/models/chair.glb" at={[5.8+dx,0,-1.55]} height={.85} rotation={Math.PI}/><Model url="/models/chair.glb" at={[5.8+dx,0,-4.05]} height={.85}/></group>)}
    <Box at={[10.7,1.55,-2.9]} size={[.08,1.45,2.75]} color="#f7f7f4"/>
    <Plant x={9.65} z={-5.85}/>
  </group>
}
function Lounge() {
  return <group><Model url="/models/sofa.glb" at={[5.5,0,4.45]} height={.82} rotation={Math.PI}/><Box at={[5.5,.32,2.9]} size={[1.3,.08,.75]} color="#aa825d"/>{[-.48,.48].map(x=>[-.23,.23].map(z=><Box key={`${x}${z}`} at={[5.5+x,.16,2.9+z]} size={[.06,.32,.06]} color="#4a4942"/>))}<Box at={[8.3,.58,4.2]} size={[1.4,1.1,.5]} color="#d9d6c9"/><Box at={[8.3,1.15,4.2]} size={[1.5,.08,.58]} color="#a8815d"/><Plant x={3.1} z={5.8} s={.8}/></group>
}
function EmployeeFigure({employee, selected, onSelect, meetingIndex}: {employee:Employee;selected:boolean;onSelect:()=>void;meetingIndex:number}) {
  const spot=deskSpots[employee.desk%deskSpots.length] || deskSpots[0]
  const urls=['/models/office-worker.glb','/models/female-office-worker.glb','/models/businessman.glb','/models/businesswoman.glb']
  const figure=useRef<THREE.Group>(null)
  const inMeeting=meetingIndex>=0
  const destination: [number,number,number]=inMeeting?[5.8-1.55+(meetingIndex%4)*1.05,0,meetingIndex<4?-1.55:-4.05]:[spot[0]+.88,0,spot[1]+.7]
  useFrame((_,delta)=>{if(figure.current)figure.current.position.lerp(new THREE.Vector3(...destination),1-Math.exp(-delta*2.2))})
  return <group ref={figure} position={[spot[0]+.88,0,spot[1]+.7]} onClick={e=>{e.stopPropagation();onSelect()}}>
    <Model url={inMeeting?'/models/sitting-worker.glb':urls[employee.appearance%urls.length]} at={[0,0,0]} height={inMeeting?1.25:1.7} rotation={Math.PI*.68}/>
    <mesh position={[0,.015,0]} rotation-x={-Math.PI/2}><ringGeometry args={[.43,.48,40]}/><meshBasicMaterial color={selected?'#c06e42':inMeeting?'#5d9a78':employee.status==='working'?'#5d9a78':'#75817c'} transparent opacity={selected?.95:.42}/></mesh>
    <Html center position={[0,2.12,0]} style={{pointerEvents:'none'}}><div className={`person-label ${selected?'active':''}`}><span className={`status-dot ${employee.status}`}/>{employee.name}</div></Html>
  </group>
}
function CameraRig({mode,selected}: {mode:CameraMode;selected:Employee|null}) {
  const {camera}=useThree(); const controls=useRef<OrbitControlsType>(null)
  const dest=useMemo(()=>{ if(mode==='employee'&&selected){const p=deskSpots[selected.desk%deskSpots.length];return {pos:[p[0]+5,7,p[1]+8] as [number,number,number],target:[p[0],.4,p[1]] as [number,number,number],zoom:88}}return cameraTargets[mode==='employee'?'office':mode]},[mode,selected])
  useFrame((_,delta)=>{if(mode==='free')return;const k=1-Math.exp(-delta*3);camera.position.lerp(new THREE.Vector3(...dest.pos),k);if((camera as THREE.OrthographicCamera).isOrthographicCamera){const c=camera as THREE.OrthographicCamera;c.zoom=THREE.MathUtils.lerp(c.zoom,dest.zoom,k);c.updateProjectionMatrix()}controls.current?.target.lerp(new THREE.Vector3(...dest.target),k);controls.current?.update()})
  return <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={.09} minDistance={6} maxDistance={45} maxPolarAngle={Math.PI*.48} minPolarAngle={.02} enablePan={mode==='free'} />
}
export function OfficeScene({employees,selected,mode,onSelect,quality,meetingMembers}: {employees:Employee[];selected:Employee|null;mode:CameraMode;onSelect:(employee:Employee)=>void;quality:'high'|'low';meetingMembers:string[]}) {
  return <Canvas orthographic camera={{position:[16,18,22],zoom:49,near:.1,far:100}} shadows={quality==='high'} dpr={quality==='high'?[1,1.7]:1} gl={{antialias:quality==='high',powerPreference:quality==='high'?'high-performance':'low-power'}} onPointerMissed={()=>{}}>
    <color attach="background" args={['#e7e7e2']}/><fog attach="fog" args={['#e7e7e2',33,60]}/>
    <ambientLight intensity={1.5}/><directionalLight position={[-8,14,10]} intensity={2.3} castShadow={quality==='high'} shadow-mapSize-width={1536} shadow-mapSize-height={1536} shadow-camera-left={-15} shadow-camera-right={15} shadow-camera-top={15} shadow-camera-bottom={-15} shadow-bias={-.0003}/>
    <hemisphereLight args={['#e8f2f6','#aa8060',.75]}/>
    <Suspense fallback={null}><Shell/><MeetingRoom/><Lounge/>{deskSpots.map((p,i)=><Workstation key={i} x={p[0]} z={p[1]} index={i}/>)}{employees.map(e=><EmployeeFigure key={e.id} employee={e} selected={selected?.id===e.id} onSelect={()=>onSelect(e)} meetingIndex={meetingMembers.indexOf(e.id)}/>)}</Suspense>
    <CameraRig mode={mode} selected={selected}/>
  </Canvas>
}

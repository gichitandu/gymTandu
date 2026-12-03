/**
 * Shader del Coach 3D «Orbita», copiati senza modifiche dal riferimento approvato
 * (docs/anteprime-immersivo/orbita-coach-riferimento.html, funzione build3D).
 */
export const NOISE = `
vec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;}
vec4 mod289(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 permute(vec4 x){return mod289(((x*34.)+1.)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1./6.,1./3.); const vec4 D=vec4(0.,.5,1.,2.);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
  float n_=.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.+1.; vec4 s1=floor(b1)*2.+1.; vec4 sh=-step(h,vec4(0.));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.); m=m*m;
  return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;
export const BODY_V = `varying vec3 vObj,vN,vWorld,vView,vLo;
void main(){vObj=normalize(position);vLo=transpose(mat3(modelMatrix))*normalize(-(modelMatrix*vec4(position,1.)).xyz);vN=normalize(mat3(modelMatrix)*normal);vec4 w=modelMatrix*vec4(position,1.);vWorld=w.xyz;vView=cameraPosition-w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
export const SUN_F = `${NOISE}
uniform float uTime,uPulse; varying vec3 vObj,vN,vWorld,vView;
void main(){
  vec3 p=vObj*2.2; float t=uTime*.08;
  float n=snoise(p+vec3(t,0.,-t))*.5+snoise(p*2.3-vec3(0.,t*1.7,0.))*.3+snoise(p*5.+t*2.)*.15;
  float g=smoothstep(-.25,.85,n);
  vec3 hot=vec3(1.,.92,.72)*2.1, mid=vec3(1.,.62,.24)*1.55, cool=vec3(.62,.2,.05);
  vec3 c=mix(cool,mid,smoothstep(0.,.5,g)); c=mix(c,hot,smoothstep(.55,1.,g));
  float fr=pow(clamp(1.-dot(normalize(vN),normalize(vView)),0.,1.),2.2);
  c+=vec3(1.,.55,.2)*fr*.7; c*=1.+uPulse*.9;
  gl_FragColor=vec4(c,1.);
}`;
export const PLANET_F = `${NOISE}
uniform vec3 uA,uB,uC,uHotCol,uRim; uniform float uBand,uScale,uGlow,uTime,uRough,uSeed,uRimK,uType,uLow; uniform vec4 uHot[10];
varying vec3 vObj,vN,vWorld,vView,vLo;
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){if(i>=3&&uLow>.5)break;s+=a*snoise(p);p=p*2.03+1.7;a*=.5;}return s;}
float ridge(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){if(i>=2&&uLow>.5)break;float n=1.-abs(snoise(p));s+=a*n*n;p=p*2.1+3.1;a*=.5;}return s;}
float surf(vec3 o,out vec3 col,out float wet){
  vec3 p=o*uScale+uSeed; wet=0.;
  vec3 q=p+.55*uRough*vec3(snoise(p*1.2),snoise(p*1.2+5.2),snoise(p*1.2+9.7));
  float h=0.;
  if(uType<.5){
    float y=o.y*uBand*.5+fbm(q*vec3(.4,1.6,.4))*.38*uRough;
    float b=sin(y*6.28318)*.5+.5;
    float f=fbm(q*vec3(2.,6.,2.)+vec3(uTime*.02,0.,0.));
    float m=clamp(b*.8+f*.28+.1,0.,1.); h=m*.5;
    col=mix(uB,uA,smoothstep(.12,.9,m));
    float sd=dot(o,normalize(vec3(.62,-.28,.73))); float st=smoothstep(.9,.985,sd);
    col=mix(col,uC*(.75+.25*snoise(q*4.+uTime*.05)),st*.85);
  } else if(uType<1.5){
    h=fbm(p*.62+.3*(q-p)); float sea=.02;
    float land=smoothstep(sea,sea+.05,h); wet=1.-land;
    vec3 ocean=mix(uB,uC,smoothstep(-.45,sea,h)*.85);
    vec3 ter=mix(uA*.5,uA*1.15,smoothstep(sea,.4,h)); ter=mix(ter,uB*2.2+uA*.2,smoothstep(.35,.6,h));
    col=mix(ocean,ter,land);
    float pole=smoothstep(.8,.95,abs(o.y)+h*.12); col=mix(col,vec3(.93,1.,.97),pole); wet*=1.-pole;
  } else if(uType<2.5){
    float rg=ridge(p*1.1+.3*(q-p)); h=rg*.8;
    col=mix(uB,uA,smoothstep(.15,.85,fbm(q)*.5+.5));
    col=mix(col,uC,smoothstep(.55,.9,rg)); wet=.65;
  } else if(uType<3.5){
    float w=fbm(q*1.5+fbm(q*3.)*1.6); h=w*.5;
    float m=sin(o.y*uBand*2.+w*5.)*.5+.5;
    col=mix(uB,uA,m); col=mix(col,uC,smoothstep(.2,.55,w)*.55);
  } else {
    float cr=smoothstep(.52,.72,ridge(p*2.4)); float mar=smoothstep(-.05,.3,fbm(p*.8));
    h=fbm(p*1.3)*.6-cr*.5; col=mix(uC,uA,mar); col=mix(col,uB,cr*.65);
  }
  return h;
}
void main(){
  vec3 N=normalize(vN),V=normalize(vView),L=normalize(-vWorld);
  vec3 col,col2; float wet,wet2;
  float h=surf(vObj,col,wet);
  float slope=0.;
  if(uLow<.5){ float h2=surf(normalize(vObj+vLo*.06),col2,wet2); slope=(h-h2)*5.; }
  float d=max(dot(N,L),0.);
  float dd=clamp(d*(1.+slope),0.,1.5);
  vec3 c=col*(.02+pow(dd,.85)*1.3);
  vec3 H=normalize(L+V); c+=vec3(1.,.95,.9)*pow(max(dot(N,H),0.),mix(28.,110.,wet))*wet*.8*step(.01,d);
  if(uType>.5&&uType<1.5){ float cl=smoothstep(.12,.6,fbm(vObj*uScale*1.7+vec3(uTime*.02,0.,0.)+11.)); c=mix(c,vec3(.04+dd),cl*.55); }
  c+=col*uGlow*(.28+dot(col,vec3(.33))*.75);
  float hs=0.;
  for(int i=0;i<10;i++){ float k=smoothstep(.78,.985,dot(vObj,uHot[i].xyz)); hs+=k*uHot[i].w; }
  c+=uHotCol*hs*(1.1+snoise(vObj*uScale*5.+uSeed+uTime*.2)*.5)*2.2;
  c+=uRim*pow(clamp(1.-dot(N,V),0.,1.),3.)*uRimK;
  gl_FragColor=vec4(c,1.);
}`;
export const ATMO_F = `${NOISE}
uniform vec3 uCol; uniform float uInt,uPow,uOpen,uLit,uBands,uTime,uFill; varying vec3 vObj,vN,vWorld,vView;
void main(){
  vec3 N=normalize(vN),V=normalize(vView);
  float f=pow(clamp(-dot(N,V),0.,1.),uPow);
  float lit=mix(1.,.25+.75*max(dot(N,normalize(-vWorld)),0.),uLit);
  float band=1.; if(uBands>0.) band=.6+.4*sin(vObj.y*uBands+uTime*.5+snoise(vObj*2.)*2.);
  gl_FragColor=vec4(uCol*2.,f*uInt*uOpen*lit*band*(.35+.65*uFill));
}`;
export const RING_V = `varying vec2 vP; void main(){vP=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
export const RING_F = `uniform vec3 uCol; uniform float uFill,uFlash; varying vec2 vP;
void main(){
  float a=atan(vP.y,vP.x); float t=fract(.25-a/6.2831853);
  float on=step(t,uFill); float head=exp(-abs(t-uFill)*38.)*step(.002,uFill);
  gl_FragColor=vec4(uCol*(.7+on*1.1+head*2.2+uFlash*2.),.12+on*.7+head*.6+uFlash*.4);
}`;
export const TRAIL_V = `attribute float aSize; attribute float aAlpha; uniform float uPx; varying float vA;
void main(){vA=aAlpha;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=aSize*uPx;gl_Position=projectionMatrix*mv;}`;
export const TRAIL_F = `uniform vec3 uCol; varying float vA; void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(uCol,smoothstep(.5,0.,d)*vA);}`;
export const STAR_V = `attribute float aSize,aPhase,aSpd; attribute vec3 aCol; uniform float uTime,uPx; varying vec3 vC;
void main(){float tw=.7+.3*sin(uTime*aSpd+aPhase);vC=aCol*(.75+.25*tw);gl_PointSize=max(1.,aSize*uPx*(.8+.2*tw));gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
export const STAR_F = `varying vec3 vC; void main(){float d=length(gl_PointCoord-.5);float a=smoothstep(.5,0.,d);gl_FragColor=vec4(vC,a*a*1.4);}`;
export const SKY_F = `${NOISE}
uniform float uTime,uLow; varying vec3 vObj;
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<3;i++){if(i==2&&uLow>.5)break;s+=a*snoise(p);p*=2.1;a*=.5;}return s*.5+.5;}
void main(){
  vec3 d=normalize(vObj);
  float n=fbm(d*2.2+vec3(0.,0.,uTime*.004)); float m=smoothstep(.55,.92,n);
  float n2=fbm(d*3.1+7.3-uTime*.003); float m2=smoothstep(.58,.95,n2);
  vec3 c=vec3(.42,.2,.12)*m*.07+vec3(.06,.18,.26)*m2*.07;
  gl_FragColor=vec4(c,1.);
}`;
export const DUST_V = `attribute float aPh; uniform float uTime,uPx; uniform vec3 uM; varying float vA;
void main(){
  vec3 p=position+vec3(sin(uTime*.1+aPh),cos(uTime*.13+aPh*1.7),sin(uTime*.09+aPh*2.3))*1.4;
  vec3 dv=p-uM; float d=length(dv); p+=normalize(dv+vec3(.001))*smoothstep(16.,0.,d)*5.;
  vA=.08+.3*smoothstep(26.,0.,d);
  vec4 mv=modelViewMatrix*vec4(p,1.); gl_PointSize=(1.4+2.6*smoothstep(22.,0.,d))*uPx; gl_Position=projectionMatrix*mv;
}`;
export const DUST_F = `varying float vA; void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(1.,.9,.78,smoothstep(.5,0.,d)*vA);}`;

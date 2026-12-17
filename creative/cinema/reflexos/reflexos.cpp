// Reflexos | Cafeína Creative Lab. All distances in the wave solver are metres.
#include <algorithm>
#include <cmath>
#include <vector>
#include <cstdio>
#include <cstring>
#include <dispatch/dispatch.h>
using namespace std;
using V = float __attribute__((ext_vector_type(4)));
const V zero={0,0,0,0};
constexpr int W=1920,H=804;
constexpr float pi=3.14159265f;
float sat(float a){return clamp(a,0.f,1.f);}
float smooth(float a,float b,float x){float q=sat((x-a)/(b-a));return q*q*(3-2*q);}
float sq(float x){return x*x;}
float bell(float x){return expf(-x*x);}
float noise01(unsigned s){s ^= s>>16;s*=0x7feb352d;s^=s>>15;s*=0x846ca68b;s^=s>>16;return (s>>8)/16777216.f;}
V mix(V a,V b,float f){return a+(b-a)*f;}
struct Img{
 int w,h; vector<V> a;
 Img(int x,int y):w(x),h(y),a(w*h){}
 V get(int x,int y) const{return a[w*clamp(y,0,h-1)+clamp(x,0,w-1)];}
 V at(float x,float y) const{
  x=clamp(x,0.f,w-1.01f);y=clamp(y,0.f,h-1.01f);
  int i=x,j=y; const V *p=a.data()+j*w+i;
  return mix(mix(p[0],p[1],x-i),mix(p[w],p[w+1],x-i),y-j);
 }
};
struct Lens{
 vector<Img> levels;
 void load(const char *name,bool hand=false){
  int w=hand?1254:1939,h=hand?1254:811;
  FILE *f=fopen(name,"rb"); if(!f){perror(name);exit(1);}
  levels.reserve(7);levels.emplace_back(w,h);
  vector<unsigned char> data(w*h*4);
  if(fread(data.data(),4,w*h,f)!=w*h)exit(2);fclose(f);
  for(int i=0;i<w*h;i++){
    auto b=&data[i*4];float a=b[3]/255.f;
    levels[0].a[i]=V{float(b[0]),float(b[1]),float(b[2]),1}*a;
  }
  for(int k=1;k<=6;k++){
    const auto& prev=levels[k-1];
    w/=2;h/=2;levels.emplace_back(w,h);
    for(int y=0;y<h;y++)for(int x=0;x<w;x++){
      V q=zero;
      for(int j=-1;j<=2;j++)for(int i=-1;i<=2;i++)
        q+=prev.get(2*x+i,2*y+j)*((i==-1||i==2)?1.f:3.f)*((j==-1||j==2)?1.f:3.f);
      levels[k].a[y*w+x]=q/64.f;
    }
  }
 }
 V at(float x,float y,float blur=0)const{
   blur=clamp(blur,0.f,5.99f);int n=blur;float k=1.f/(1<<n);
   x=(x+.5f)*k;y=(y+.5f)*k;
   auto p=levels[n].at(x-.5f,y-.5f);
   if(blur-n<.002f)return p;
   return mix(p,levels[n+1].at(.5f*x-.5f,.5f*y-.5f),blur-n);
 }
};
Lens dry,lit,street,hand;
// Radial Fourier-Bessel expansion for a local disturbance in shallow water.
// omega^2=(g k + surface tension/density k^3)tanh(k d). Height and
// both components of the normal are evaluated on the perspective grid.
constexpr int N=2000,K=200;
constexpr float dr=.00025f,dk=7.f;
struct Pair{float height,slope;};
Pair basis[N][K];
void initwaves(){
 dispatch_apply(N,DISPATCH_APPLY_AUTO,^(size_t i){
   for(int j=0;j<K;j++){float k=(j+.5f)*dk;
     basis[i][j]={float(j0(i*dr*k)),-k*float(j1(i*dr*k))};}
 });
}
struct Wave{
 float x,y,age;Pair lut[N];bool active;
 void set(float x0,float y0,float dt,float width,float amp){
  x=x0;y=y0;age=dt;active=dt>0&&dt<2.45f;if(!active)return;
  float coeff[K];float strength=amp*width*width*dk*smooth(0,.025f,dt)*smooth(2.45f,1.8f,dt);
  for(int j=0;j<K;j++){
    float k=(j+.5f)*dk,omega=sqrtf((9.81f*k+.000073f*k*k*k)*tanhf(.010f*k));
    coeff[j]=strength*k*expf(-.5f*sq(k*width)-(.95f+.0000038f*k*k)*dt)*cosf(omega*dt);
  }
  for(int i=0;i<N;i++){
    float h=0,s=0;for(int j=0;j<K;j++){h+=coeff[j]*basis[i][j].height;s+=coeff[j]*basis[i][j].slope;}
    lut[i]={h,s};
  }
 }
 void eval(float X,float Y,float& z,float& dx,float& dy)const{
  if(!active)return;
  float a=X-x,b=Y-y,r=sqrtf(a*a+b*b+1e-11f),v=r/dr;
  if(v>N-2 || r>age*.5f+.055f)return;
  int i=int(v);float l=v-i;
  z+=lut[i].height*(1-l)+lut[i+1].height*l;
  float s=(lut[i].slope*(1-l)+lut[i+1].slope*l)/r;
  dx+=s*a;dy+=s*b;
 }
};
constexpr float F=3550.f, pitch=.418f, ct=.908446f, scale=.000208f;
constexpr float hc=F*pitch*scale, yc=F*ct*scale;
constexpr float tx=1070,ty=421;
float planeY(float y){float v=(y-405)/F;return hc*(ct-pitch*v)/(pitch+v*ct)-yc;}
float planeX(float x,float y){return (x-970)*hc/(F*pitch+(y-405)*ct);}
struct Shot{
 float t,zoom,shiftx,shifty,fx,fy,focus,depth,roll,flex,swivel,contact;
 float x0=planeX(tx,ty),y0=planeY(ty);
 Wave waves[7];
 void setup(float time){
  t=time;
  zoom=1.014f+.074f*smooth(-1.9f,6.5f,t)+.006f*sin(t*1.1f);
  shiftx=7*sin(1.08f*t)+1.4f*sin(3*t)+1.6f*t;
  shifty=3*cos(.94f*t)+1.1f*cos(3.2f*t)-5;
  float u=smooth(.64f,2.55f,t),lift=smooth(2.94f,4.23f,t);
  float hover=bell((t-2.13f)/.17f);
  fx=tx+294*(1-u)+396*lift-7*hover+2.1f*sin(6*(t-2.38f));
  fy=ty-653*(1-u)-724*lift+13*smooth(2.29f,2.49f,t)-12*hover+sin(8*t);
  depth=fy-ty;
  roll=.035f+.17f*(1-u)-.105f*lift+.046f*sin(3.35f*t);
  flex=.058f*bell((t-2.75f)/.32f)-.029f*hover-.079f*lift;
  swivel=.13f*(1-u)+.1f*lift;
  contact=smooth(-5.f,6.f,depth);
  focus=.5f*(1-smooth(-.12f,.76f,t))+.97f*smooth(1.26f,2.57f,t)*(1-smooth(3.17f,4.48f,t));
  waves[0].set(x0,y0,t-2.417f,.00495f,-.00222f);
  waves[1].set(x0+.001f,y0,t-3.04f,.0049f,.00143f);
  waves[2].set(x0+.0136f,y0,t-3.298f,.0028f,-.00082f);
  waves[3].set(-.124f,.074f,t+.24f,.0036f,-.00039f);
  waves[4].set(.159f,-.059f,t-.67f,.003f,-.00030f);
  waves[5].set(-.152f,-.148f,t-1.66f,.0026f,-.00016f);
  waves[6].set(.172f,.095f,t-4.44f,.0031f,-.00022f);
 }
 // Articulated finger: proximal, middle, distal flexion and wrist rotation.
 // Perspective texture sampled in local coordinates of the joints.
 V finger(float px,float py,bool mirror,float blur)const{
   float i=px-fx,j=py-fy;
   float angle=roll+flex*smooth(0,320,-j)+.036f*flex*12*smooth(150,440,-j);
   float si=sinf(angle),co=cosf(angle);
   float a=(co*i+si*j),b=(-si*i+co*j);
   float k=1.025f+swivel+.000082f*b;
   float x=240+a*k,y=1199+b*k;
   if(x<5||x>1250||y<0||y>1215)return zero;
   if(mirror){x+=.11f*(1199-y)*smooth(1220,1000,y);y-=.012f*a;}
   float fold=(.8f*flex+.028f*cosf(4*t))*smooth(350,530,x);
   x+=fold*(y-580);y-=fold*(x-530);
   auto c=hand.at(x,y,blur);
   c*=V{.93f,.91f,.96f,1.f};
   c+=V{1.9f,4.f,6.f,0}*c.w;
   return c;
 }
 V pixel(float ax,float ay)const{
  float x=(ax-960)/zoom+970+shiftx, y=(ay-402)/zoom+405+shifty;
  float u=(x-970)/F, v=(y-405)/F;
  float vx=u,vy=ct-pitch*v,vz=-pitch-ct*v;
  float l=-hc/vz,X=vx*l,Y=vy*l-yc;
  float dx=0,dy=0,z=0;
  for(auto& w:waves)w.eval(X,Y,z,dx,dy);
  // Low-amplitude wind waves below the visible rings.
  dx+=.00042f*cosf(X*83+Y*31-t*13)+.00017f*cosf(155*X-124*Y+23*t)+.00008f*sinf(260*X+Y*377-t*54);
  dy+=.00027f*cosf(X*83+Y*31-t*13)-.00025f*cosf(155*X-124*Y+23*t)+.00039f*sinf(Y*75-t*17)+.00011f*sinf(260*X+Y*377-t*54);
  float mx=X-planeX(fx,ty),my=Y-y0;
  float r=sqrtf(mx*mx+my*my+1e-10f);
  if(r<.022f&&contact>0){
   float d=r-(.0031f+.0018f*contact);
   float h=.00057f*contact*expf(-fabsf(d)*510);
   z+=h;dx-=510*h*mx/r;dy-=510*h*my/r;
  }
  // Intersect the reflected camera ray with the virtual cinema.
  float mul=2*(dx*vx+dy*vy-vz)/(1+dx*dx+dy*dy);
  float rx=vx-dx*mul,ry=vy-dy*mul,rz=vz+mul;
  float denom=max(.53f,ry*ct+rz*pitch);
  float ex=rx*F/denom, ey=(rz*ct-ry*pitch)*F/denom;
  float sx=970+.985f*ex*(1.f-.000115f*ey),sy=390-1.003f*ey;
  float rough=min(2.25f,(fabsf(dx)+fabsf(dy))*142);
  float blow=smooth(732,840,sy)+smooth(89,-6,sy)+smooth(825,1070,abs(ex));
  float blur=.93f+1.75f*focus+.47f*rough+blow*.87f;
  auto refl=lit.at(sx,sy,blur);
  float lum=max(refl.x,refl.y);
  refl*=V{.84f,.77f,.75f,1.f}*(.44f+.78f*smooth(49,249,lum));
  refl+=V{9,4,1,0}*bell((sy-212)/95.f)*smooth(90,175,lum);
  refl=mix(refl,V{12,20,34,1},sat(.86f*blow));
  // Reflected soft specular above the facade and glancing light on crests.
  float crest=bell((sy+36)*.027f)*bell((sx-1100)*.0021f);
  refl+=V{194,165,105,0}*crest;
  refl+=V{110,85,50,0}*(smooth(.004f,.026f,fabsf(dy))*bell((sy-293)/104)*smooth(137,220,lum));
  // Project the much nearer virtual finger into the mirror. Its reflected
  // ray has a shorter optical lever than the distant sign.
  float lever=clamp((y-ty)/585.f,.007f,.62f);
  float hx=x+(ex-(x-970))*lever,hy=ty*2-y-(ey-(y-405))*lever+z*5300;
  if(y>ty-10&&fy>0&&x>fx-170){
   auto h=finger(hx,hy,true,1.5f+rough+.75f*(1-focus));
   refl=refl*(1-h.w)+h*V{.62f,.63f,.76f,1};
  }
  auto base=street.at(x,y,.11f+(1-focus)*.76f);
  // Use local chroma to exclude the protruding grit and copper leaf.
  float edge=smooth(13,29,base.z-base.x)*smooth(2,12,base.y-base.x);
  float perimeter=min(min(1.f,smooth(-4,54,y)),smooth(798,746,y));
  float mask=edge+(1-edge)*smooth(248,382,x)*smooth(1860,1540,x)*smooth(68,169,y)*smooth(696,630,y);
  mask*=smooth(-4,8,base.z-base.x);
  mask*=.47f+.53f*smooth(0,340,x)*smooth(1938,1660,x);
  mask*=.65f+.35f*smooth(10,130,y)*smooth(773,640,y);
  mask*=perimeter;
  float fresnel=clamp(.91f-(mul-.84f)*.97f,.42f,1.24f);
  float cover=1-.25f*smooth(247,402,abs(y-405));
  V col=base+mask*cover*(fresnel*refl+V{-7,-12,-16,0});
  if(fy>-35&&x>fx-112&&y<ty+12){
    auto obj=finger(x,y,false,.24f+(1-focus)*1.62f+smooth(330,555,fy-y)*1.78f);
    float line=ty+2.2f-.0045f*min(1800.f,sq(x-fx))-z*4500;
    float a=smooth(line+1,line-1,y);
    col=col*(1-obj.w*a)+obj*a;
    if(fabsf(y-line)<3)col+=V{132,87,43,0}*obj.w*contact*bell((y-line)*.77f);
  }
  // Capillary bridge and one bead pulled off the fingertip by gravity.
  if(t>3.04f && t<3.30f && fabsf(x-fx)<85){
    float dt=t-3.22f;
    float cy=ty-74.f-520*dt+18740*dt*dt;
    float cx=tx+35+344*dt;
    if(dt<0){cx=fx-2;cy=fy+1;}
    float bridge=smooth(3.04f,3.09f,t)*smooth(3.12f,3.07f,t);
    float length=ty-fy;
    float w=5.f+bridge*max(0.f,.47f*length);
    float k=(y-cy)/(w+1.6f),q=(x-cx)/5.8f;
    float bead=sqrtf(k*k+q*q);
    if(bead<1.24f){
      float gleam=bell((q+.5f)*3.9f)*bell((k+.33f)*5);
      auto beadColor=V{17,27,32,0}+V{210,144,68,0}*bell((k-.58f)*5)+V{199,181,134,0}*gleam;
      col=mix(col,beadColor,smooth(1.22f,.77f,bead)*smooth(3.05f,3.14f,t));
    }
    if(y>fy-4&&y<ty+2&&bridge>0){
      float w=2+9*sq(2*(y-fy)/max(1.f,length)-1);
      col=mix(col,V{41,26,20,0}+V{185,127,69,0}*bell((x-fx+1+w*.65f)/1.6f),bridge*smooth(w+1,w-1,fabsf(x-fx+2)));
    }
  }
  return col;
 }
};
V facade(float x,float y,float t,bool final){
 float zoom=final?1.31f+.044f*t:1.012f+.024f*t;
 x=(x-960)/zoom+970+2.5f*sin(t*2);
 y=(y-402)/zoom+(final?366:405)+1.7f*cos(2.32f*t);
 float b=.12f+smooth(660,820,y)*1.4f+smooth(750,1020,fabsf(x-970))*.55f;
 auto c=dry.at(x,y,b)*V{.90f,.936f,1,1};
 if(!final){
  float light=bell((x+300-1810*t+.8f*y)/425)*smooth(0,320,y);
  float glint=bell((x-140-1720*t+.77f*y)/220)*smooth(0,300,y);
  c+=V{.53f,.36f,.2f,0}*c*light+V{5,5,3,0}*light+V{.43f,.39f,.32f,0}*glint*c;
 }else{
  float strike=.31f*smooth(.25f,.29f,t)*smooth(.36f,.29f,t)+smooth(.43f,.55f,t);
  float reach=max(0.f,t-.88f)*1400;
  float litrow=1-smooth(reach+27,reach+86,fabsf(x-978));
  auto bright=lit.at(x,y,b);
  float bulbs=smooth(281,304,y)*smooth(373,354,y);
  float halo=bell((x-978)/160)*bell((y-323)/94)*strike;
  float glow=bell((y-323)/116)*smooth(reach+70,reach-66,abs(x-978));
  float power=(.15f*halo+bulbs*litrow*strike+.18f*glow)*smooth(159,239,y);
  c+=sat(power)*(bright-c);
  c+=V{25,13,4,0}*(halo+.42f*glow);
  // Spill on the wall below the marquee, no change to the closed doors.
  c+=V{21,10,2,0}*(glow+.72f*halo)*smooth(336,410,y);
  c+=V{19,11,3,0}*bell((y-317)/4.f)*bell((x-977)/340)*strike;
 }
 // Sparse runoff from the lip of the canopy.
 const float drains[6]={246,1592,792,1160,419,1420};
 for(int i=0;i<6;i++){
   float a=t+.537f*i+(final?.27f:0);
   float phase=fmodf(a,1.27f+.1f*i);
   if(phase>.74f)continue;
   float offset=x-drains[i]+6*phase;
   if(fabsf(offset)>6)continue;
   float top=288+925*phase*phase;
   float radius=1.18f+phase*12;
   float fall=bell(offset*1.21f)*bell((y-top)/radius);
   float tail=bell(offset*1.42f)*bell((y-top+38*phase)/(1+16*phase));
   c+=(V{43,48,49,0}+(final&&t>1?V{40,12,0,0}:zero))*(fall+tail*.33f);
 }
 return c;
}
unsigned char output[H][W][3];
void frame(int n,int samples){
 const bool water=n>=36&&n<162;
 const bool final=n>=162;
 if(water && (n<68||n>135))samples=min(samples,3);
 float t=(n-(water?36:final?162:0))/24.f;
 vector<Shot> scene(samples);
 if(water)for(int i=0;i<samples;i++)scene[i].setup(t+((i+.5f)/samples-.5f)/48.f);
 const Shot *s=scene.data();
 dispatch_apply(H,DISPATCH_APPLY_AUTO,^(size_t j){
  float y=j+.5f;
  for(int i=0;i<W;i++){
    float x=i+.5f;V c=zero;
    if(water){
      for(int k=0;k<samples;k++)c+=s[k].pixel(x,y);
      c/=float(samples);
    }else c=facade(x,y,t,final);
    float vign=1-.23f*sq(sq((x-960)/1080)+.70f*sq((y-402)/535));
    float grain=(noise01(n*3191077+j*W+i)+noise01((n*W+j)*1031551+i*31)-1)*5.6f;
    c=c*vign+V{.3f,1.3f,2.4f,0}+grain;
    if(water)c*=V{1.01f,1.015f,.97f,1.f};
    else c*=V{.945f,.951f,.946f,1.f};
    for(int k=0;k<3;k++)output[j][i][k]=clamp(c[k]+.5f,0.f,255.f);
  }
 });
 fwrite(output,1,sizeof(output),stdout);
}
#ifndef REFLEXOS_LIBRARY
int main(int argc,char**argv){
 if(argc!=4)return 1;
 dry.load("cache/fechado.rgba");lit.load("cache/aceso.rgba");street.load("cache/agua.rgba");hand.load("cache/mao.rgba",true);
 initwaves();
 for(int n=atoi(argv[1]);n<atoi(argv[2]);n++){if(n%12==0)fprintf(stderr,"frame %d\n",n);frame(n,atoi(argv[3]));}
}
#endif

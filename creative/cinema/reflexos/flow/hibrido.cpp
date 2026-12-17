#define REFLEXOS_LIBRARY
#include "../reflexos.cpp"
constexpr int w=1280,h=720;
unsigned char base[h][w][3],src[h][w][3],out[h][w][3];
int main(){
 initwaves();
 fread(base,1,sizeof base,stdin);
 for(int f=0;f<144;f++){
 if(fread(src,1,sizeof src,stdin)!=sizeof src)return 1;
 float t=f/24.f;
 Wave a,b,c;
 a.set(0,0,t-1.84,.005,-.0017);
 b.set(.024,0,t-2.34,.005,.0012);
 c.set(.044,0,t-2.91,.004,-.001);
 dispatch_apply(h,DISPATCH_APPLY_AUTO,^(size_t j){
 int y=j;
 for(int x=0;x<w;x++){
 float X=(x-714)*.00038,Y=(y-364)*.00083,z=0,dx=0,dy=0;
 a.eval(X,Y,z,dx,dy);b.eval(X,Y,z,dx,dy);c.eval(X,Y,z,dx,dy);
 float water=smooth(112,200,y)*smooth(605,538,y);
 float u=clamp(x+water*(420*dx+.32f*sinf(y*.1+t*7)),0.f,1278.f);
 float v=clamp(y+water*(665*dy+.43f*cosf(x*.04+y*.08+t*5)),0.f,718.f);
 int i=u,k=v;u-=i;v-=k;
 float tip=710+135*smooth(1.85,3.46,t);
 float top=367-350*smooth(2.94,3.92,t);
 float hand=smooth(tip-162,tip-24,x)*smooth(top+46,top+4,y)*smooth(4.13,3.86,t);
 float shadow=smooth(575,718,x)*smooth(1170,950,x)*smooth(3.23,2.65,t)*smooth(610,452,y)*.78;
 float m=max(max(hand,shadow),smooth(2.34,1.78,t));
 for(int l=0;l<3;l++){
 float p=(1-v)*((1-u)*base[k][i][l]+u*base[k][i+1][l])+v*((1-u)*base[k+1][i][l]+u*base[k+1][i+1][l]);
 out[y][x][l]=roundf(p+m*(src[y][x][l]-p));
 }
 }
 });
 fwrite(out,1,sizeof out,stdout);
 }
}

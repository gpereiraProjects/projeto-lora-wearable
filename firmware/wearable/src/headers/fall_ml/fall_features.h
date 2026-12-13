// Features V2.1a: 200 amostras XYZ em g, 100 Hz.
#pragma once
#include <math.h>
#include <stdint.h>
#define FS 100
#define WIN 200
#define N_FEATURES 18
#define FALL_PEAK_G 2.0f
static inline float vecStd(const float (*w)[3], int begin, int end) {
  float mean[3]={}; const int n=end-begin;
  for(int i=begin;i<end;++i) for(int j=0;j<3;++j) mean[j]+=w[i][j];
  for(int j=0;j<3;++j) mean[j]/=n;
  float sum=0;
  for(int i=begin;i<end;++i) for(int j=0;j<3;++j) {const float d=w[i][j]-mean[j];sum+=d*d;}
  return sqrtf(sum/n);
}
static inline int computeFeatures(const float (*w)[3], float *f) {
  float mag[WIN], sum=0, mn=1e30f,mx=-1; int p=0;
  float first[3]={},last[3]={};
  for(int i=0;i<WIN;++i) {
    float m=sqrtf(w[i][0]*w[i][0]+w[i][1]*w[i][1]+w[i][2]*w[i][2]);
    mag[i]=m;sum+=m;if(m>mx){mx=m;p=i;}if(m<mn)mn=m;
    for(int k=0;k<3;++k){if(i<35)first[k]+=w[i][k];if(i>=165)last[k]+=w[i][k];}
  }
  for(int k=0;k<3;++k){first[k]/=35;last[k]/=35;}
  const float a=sqrtf(first[0]*first[0]+first[1]*first[1]+first[2]*first[2]);
  const float b=sqrtf(last[0]*last[0]+last[1]*last[1]+last[2]*last[2]);
  float c=(a<1e-6f || b<1e-6f)?0:(first[0]*last[0]+first[1]*last[1]+first[2]*last[2])/(a*b);
  c=fmaxf(-1,fminf(1,c));
  float mean=sum/WIN,var=0,jmax=0,jsum=0,premin=1e30f,energy=0,postsum=0;int ff=0,width=0;
  int before=p-50;if(before<0)before=0;int beforeend=p-10;if(beforeend<1)beforeend=1;
  int region=p-15;if(region<0)region=0;int regionend=p+15;if(regionend>=WIN)regionend=WIN-1;
  int after=p+25;if(after>=WIN)after=WIN-1;int ffstart=p-40;if(ffstart<0)ffstart=0;
  for(int i=0;i<WIN;++i){
    float d=mag[i]-mean;var+=d*d;
    if(i<=p && mag[i]<premin)premin=mag[i];
    if(i>=ffstart && i<=p && mag[i]<0.65f)++ff;
    if(i>=region && i<=regionend){if(mag[i]>=1.6f)++width;float e=mag[i]-1;energy+=e*e;}
    if(i>=after)postsum+=mag[i];
    if(i){float j=fabsf(mag[i]-mag[i-1])*100;if(j>jmax)jmax=j;jsum+=j;}
  }
  f[0]=mean;f[1]=sqrtf(var/WIN);f[2]=mx;f[3]=mn;f[4]=mx-mn;f[5]=premin;f[6]=jmax;f[7]=jsum/(WIN-1);
  f[8]=c;f[9]=a;f[10]=b;f[11]=(float)ff;f[12]=(float)width;f[13]=energy/(regionend-region+1);
  f[14]=vecStd(w,0,WIN);f[15]=vecStd(w,before,beforeend+1);f[16]=vecStd(w,after,WIN);f[17]=postsum/(WIN-after);
  return p;
}

#include <cstdio>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
#include "resultado_v21_producao/fall_features.h"
#include "resultado_v21_producao/fall_model.h"
int main(){
#ifdef _WIN32
_setmode(_fileno(stdin),_O_BINARY);_setmode(_fileno(stdout),_O_BINARY);
#endif
float w[WIN][3], f[N_FEATURES+2];while(fread(w,sizeof(w),1,stdin)==1){int p=computeFeatures(w,f);f[N_FEATURES]=fallPredict(f);f[N_FEATURES+1]=(float)p;if(fwrite(f,sizeof(f),1,stdout)!=1)return 2;}return 0;}

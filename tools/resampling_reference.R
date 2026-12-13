# Independent base-R optimizer for the reused beta-binomial likelihood.
args<-commandArgs(trailingOnly=TRUE)
# Conditional two-age comparisons. All methods here assume independent plates.
# Beta-binomial mean/precision MLE is implemented in base R to avoid reliance
# on the installed glmmTMB/TMB binary-version combination.
bb_loglik <- function(y,n,p,rho) {
 if(rho < 1e-6) return(sum(dbinom(y,n,p,log=TRUE)))
 v<-numeric(length(y)); lo<-p<=0; hi<-p>=1; mid<-!(lo|hi)
 if(any(lo & y!=0) || any(hi & y!=n))return(-Inf)
 if(any(mid)){
  prec<-(1-rho)/rho; aa<-p[mid]*prec; bb<-(1-p[mid])*prec
  v[mid]<-lchoose(n[mid],y[mid])+lbeta(y[mid]+aa,n[mid]-y[mid]+bb)-lbeta(aa,bb)
 }
 sum(v)
}
bb_fit <- function(y,n,g,starts=c(.01,.1,.35),hessian=FALSE) {
 g<-as.integer(factor(g)); k<-max(g)
 totals<-vapply(seq_len(k),function(i)sum(n[g==i]),0)
 sums<-vapply(seq_len(k),function(i)sum(y[g==i]),0)
 p0<-sums/totals; active<-which(p0>0&p0<1)
 llbin<-bb_loglik(y,n,p0[g],0)
 if(!length(active))return(list(p=p0,rho=0,ll=llbin,par=numeric(),conv=0,binomial=TRUE))
 decode<-function(par){p<-p0;p[active]<-plogis(par[seq_along(active)]);list(p=p,rho=plogis(tail(par,1)))}
 fn<-function(par){a<-decode(par);-bb_loglik(y,n,a$p[g],a$rho)}
 op<-lapply(starts,function(r)optim(c(qlogis(p0[active]),qlogis(r)),fn,method='L-BFGS-B',lower=c(rep(-20,length(active)),-13.8),upper=c(rep(20,length(active)),8),control=list(factr=1e8,maxit=300)))
 best<-op[[which.min(vapply(op,function(x)x$value,0))]]
 if(-best$value<llbin+1e-5)return(list(p=p0,rho=0,ll=llbin,par=numeric(),conv=best$convergence,binomial=TRUE))
 a<-decode(best$par)
 ans<-list(p=a$p,rho=a$rho,ll=-best$value,par=best$par,conv=best$convergence,binomial=FALSE)
 if(hessian)ans$H<-optimHess(best$par,fn)
 ans
}

cases<-jsonlite::fromJSON(args[1],simplifyVector=FALSE)
ids<-unique(c(seq(1,length(cases)-8,length.out=35),seq(length(cases)-7,length(cases))))
out<-lapply(as.integer(ids),function(i){
 c<-cases[[i]];a<-do.call(rbind,lapply(c$a,as.data.frame));b<-do.call(rbind,lapply(c$b,as.data.frame))
 y<-c(a$alive,b$alive);n<-c(a$alive+a$dead,b$alive+b$dead);g<-c(rep(1,nrow(a)),rep(2,nrow(b)))
 f<-bb_fit(y,n,g,starts=c(.001,.01,.1,.35,.7));z<-bb_fit(y,n,rep(1,length(y)),starts=c(.001,.01,.1,.35,.7))
 v<-100*y/n;r<-rank(v,ties.method="average");k<-nrow(a);observed<-abs(sum(r[seq_len(k)])-k*(length(v)+1)/2)
 exact<-if(length(v)<=16)mean(combn(length(v),k,FUN=function(ix)abs(sum(r[ix])-k*(length(v)+1)/2))>=observed-1e-10)else NA_real_
 list(case_id=c$case_id,probabilities=f$p,rho=f$rho,null_rho=z$rho,null_probability=z$p[1],statistic=max(0,2*(f$ll-z$ll)),rank_permutation_p=exact)
})
jsonlite::write_json(out,args[2],auto_unbox=TRUE,digits=17,na="null")
cat(length(out),"independent beta-binomial and exact-permutation reference cases\n")

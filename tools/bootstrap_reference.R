# Refit exactly the simulated datasets used in the JavaScript bootstrap.
args<-commandArgs(trailingOnly=TRUE)
for(ex in parse(file.path(dirname(args[3]),'resampling_reference.R'))){
 if(is.call(ex)&&identical(ex[[1]],as.name('<-'))&&is.symbol(ex[[2]])&&as.character(ex[[2]])%in%c('bb_loglik','bb_fit'))eval(ex)
}
d<-jsonlite::fromJSON(args[1],simplifyVector=FALSE)
stat<-function(a,b){
 y<-c(vapply(a,`[[`,0,'y'),vapply(b,`[[`,0,'y'));n<-c(vapply(a,`[[`,0,'n'),vapply(b,`[[`,0,'n'));g<-c(rep(1,length(a)),rep(2,length(b)))
 f<-bb_fit(y,n,g,starts=c(.001,.03,.3,.7));z<-bb_fit(y,n,rep(1,length(y)),starts=c(.001,.03,.3,.7));max(0,2*(f$ll-z$ll))
}
observed<-stat(d$a,d$b)
tail<-vapply(d$samples,function(z)stat(z$a,z$b)>=observed-1e-7,TRUE)
p<-(sum(tail)+1)/(length(tail)+1)
stopifnot(abs(p-d$expected_p)<1e-12)
jsonlite::write_json(list(result='PASS',simulations=length(tail),p_value=p,tail_count=sum(tail),statistic=observed),args[2],auto_unbox=TRUE,digits=17)
cat('Independent R refits:',length(tail),'simulations; bootstrap P =',p,'\n')

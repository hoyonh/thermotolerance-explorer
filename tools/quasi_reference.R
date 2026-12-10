# Test-only reference. Runtime remains a static, local browser viewer.
args <- commandArgs(trailingOnly = TRUE)
d <- read.csv(args[1], stringsAsFactors = FALSE)
# Read only the manuscript test function; do not execute the plotting script.
env <- new.env(parent = globalenv())
for (expr in parse(args[3])) {
  if (is.call(expr) && identical(expr[[1]], as.name('<-')) && identical(expr[[2]], as.name('p_binom_test'))) eval(expr, env)
}
stopifnot(is.function(env$p_binom_test))
results <- lapply(split(d, d$case_id), function(z) {
  z$g <- factor(z$g)
  warnings <- character()
  out <- withCallingHandlers(tryCatch({
    full <- glm(cbind(alive, dead) ~ g, data = z, family = quasibinomial())
    null <- glm(cbind(alive, dead) ~ 1, data = z, family = quasibinomial())
    dispersion <- if (full$df.residual > 0) summary(full)$dispersion else NA_real_
    phi <- max(1, dispersion)
    f <- (null$deviance - full$deviance) / phi
    list(case_id = z$case_id[1], residual_df = full$df.residual, dispersion_raw = dispersion,
         dispersion_used = phi, f_statistic = f,
         p_value = if (full$df.residual > 0) pf(f, 1, full$df.residual, lower.tail = FALSE) else NA_real_,
         manuscript_p_value = env$p_binom_test(cbind(alive, dead) ~ g, cbind(alive, dead) ~ 1, z, method = 'quasi_floor'),
         converged = isTRUE(full$converged) && isTRUE(null$converged))
  }, error = function(e) list(case_id = z$case_id[1], error = conditionMessage(e))),
  warning = function(w) { warnings <<- c(warnings, conditionMessage(w)); invokeRestart('muffleWarning') })
  out$warnings <- warnings; out
})
jsonlite::write_json(list(R_version = R.version.string, source_function_sha256 = args[4], results = results), args[2], auto_unbox = TRUE, digits = 17, pretty = FALSE, na = 'null', null = 'null')

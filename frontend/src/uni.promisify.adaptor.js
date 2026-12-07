uni.addInterceptor({
  returnValue(res) {
    if (!(!!res && (typeof res === "object" || typeof res === "function") && typeof res.then === "function")) {
      return res;
    }
    return new Promise((resolve, reject) => {
      res[0] = (res[0] === undefined ? {} : res[0]);
      res[0] = { ...res[0], errMsg: res[0].errMsg || "" };
      if (res[0].errMsg.indexOf(":ok") > -1) {
        resolve(res[0]);
      } else {
        reject(res);
      }
    });
  },
});

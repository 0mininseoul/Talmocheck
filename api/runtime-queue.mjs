import {queueClient} from '../server/dispatch.mjs';
import {getRuntime} from '../server/vercel-runtime.mjs';
export default queueClient.handleNodeCallback(async message=>{
  const {dispatcher,providers}=getRuntime();
  await dispatcher.callback(message,{providers});
},{visibilityTimeoutSeconds:360,retry:(_error,metadata)=>({afterSeconds:Math.min(3600,30*2**Math.min(metadata.deliveryCount,7))})});

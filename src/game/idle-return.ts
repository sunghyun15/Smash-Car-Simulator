export const IDLE_WARNING_AFTER_MS=30_000;
export const IDLE_RETURN_AFTER_MS=40_000;

/** Wall-clock inactivity, independent of car movement, physics speed and pause. */
export class IdleReturnTimer {
  private lastActivity:number;
  private expired=false;
  private readonly held=new Set<string>();

  constructor(now:number){this.lastActivity=now;}

  activity(now:number):void {this.lastActivity=now;this.expired=false;}
  press(control:string,now:number):void {this.held.add(control);this.activity(now);}
  release(control:string,now:number):void {this.held.delete(control);this.activity(now);}
  releaseAll(now:number):void {
    // Losing focus releases real controls, but simply switching tabs is not input.
    if(this.held.size){this.held.clear();this.activity(now);}
  }
  tick(now:number):{countdown:number|null;returnToTitle:boolean} {
    if(this.expired||this.held.size)return {countdown:null,returnToTitle:false};
    const elapsed=Math.max(0,now-this.lastActivity);
    if(elapsed<IDLE_WARNING_AFTER_MS)return {countdown:null,returnToTitle:false};
    if(elapsed>=IDLE_RETURN_AFTER_MS){this.expired=true;return {countdown:null,returnToTitle:true};}
    return {countdown:Math.ceil((IDLE_RETURN_AFTER_MS-elapsed)/1000),returnToTitle:false};
  }
}

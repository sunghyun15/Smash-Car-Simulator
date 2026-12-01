import {useEffect,useState} from 'react';
import {IdleReturnTimer} from '../game/idle-return';

const drivingKeys=new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','ShiftLeft','ShiftRight','ControlLeft','ControlRight']);

export function useIdleReturn(enabled:boolean,onReturnToTitle:()=>void):number|null {
  const [countdown,setCountdown]=useState<number|null>(null);
  useEffect(()=>{
    setCountdown(null);
    if(!enabled)return;
    const timer=new IdleReturnTimer(performance.now());let displayed:number|null=null;
    const publish=(next:number|null)=>{if(next!==displayed){displayed=next;setCountdown(next);}};
    const activity=()=>{timer.activity(performance.now());publish(null);};
    const keyDown=(event:KeyboardEvent)=>{
      if(drivingKeys.has(event.code))timer.press(event.code,performance.now());else timer.activity(performance.now());
      publish(null);
    };
    const keyUp=(event:KeyboardEvent)=>{timer.release(event.code,performance.now());publish(null);};
    const pointerDown=(event:PointerEvent)=>{timer.press(`pointer:${event.pointerId}`,performance.now());publish(null);};
    const pointerUp=(event:PointerEvent)=>{timer.release(`pointer:${event.pointerId}`,performance.now());publish(null);};
    const check=()=>{const result=timer.tick(performance.now());publish(result.countdown);if(result.returnToTitle)onReturnToTitle();};
    const blur=()=>timer.releaseAll(performance.now());
    const visibility=()=>{if(document.hidden)blur();else check();};
    window.addEventListener('keydown',keyDown,true);
    window.addEventListener('keyup',keyUp,true);
    window.addEventListener('pointerdown',pointerDown,{capture:true,passive:true});
    window.addEventListener('pointerup',pointerUp,{capture:true,passive:true});
    window.addEventListener('pointercancel',pointerUp,{capture:true,passive:true});
    window.addEventListener('pointermove',activity,{passive:true});
    window.addEventListener('wheel',activity,{passive:true});
    window.addEventListener('input',activity,true);
    window.addEventListener('blur',blur);
    document.addEventListener('visibilitychange',visibility);
    const interval=window.setInterval(check,100);
    return ()=>{
      window.clearInterval(interval);
      window.removeEventListener('keydown',keyDown,true);
      window.removeEventListener('keyup',keyUp,true);
      window.removeEventListener('pointerdown',pointerDown,true);
      window.removeEventListener('pointerup',pointerUp,true);
      window.removeEventListener('pointercancel',pointerUp,true);
      window.removeEventListener('pointermove',activity);
      window.removeEventListener('wheel',activity);
      window.removeEventListener('input',activity,true);
      window.removeEventListener('blur',blur);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[enabled,onReturnToTitle]);
  return countdown;
}

using UnityEngine;
namespace CarSimulator {
 public sealed class WorldPickup:MonoBehaviour {
  public bool raceOnly;
  public float boosterAmount=35;
  public GameObject visual;
  Vector3 initial;float hiddenUntil;
  void Awake(){initial=transform.position;}
  void Update(){if(visual){visual.SetActive(Time.time>=hiddenUntil);visual.transform.Rotate(0,Time.deltaTime*55,0,Space.Self);var p=initial;p.y+=Mathf.Sin(Time.time*2+initial.x)*.12f;transform.position=p;}}
  void OnTriggerEnter(Collider other){if(Time.time<hiddenUntil)return;var car=other.attachedRigidbody?other.attachedRigidbody.GetComponent<PlayerCar>():null;if(!car)return;if(raceOnly&&!GameController.Instance.RaceRunning)return;car.Refill(boosterAmount);hiddenUntil=Time.time+(raceOnly?99999:15);EngineAudio.PlayCue(transform.position,900,.15f);}
  void OnEnable(){hiddenUntil=0;}
 }
}

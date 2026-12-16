using UnityEngine;
namespace CarSimulator {
 public sealed class CheckpointGate:MonoBehaviour {
  [Min(0)] public int index;
  public GameObject guidanceVisual;
  public bool finish;
  void OnTriggerEnter(Collider other){var player=other.attachedRigidbody?other.attachedRigidbody.GetComponent<PlayerCar>():null;if(player&&GameController.Instance)GameController.Instance.PassCheckpoint(this);}
  public void SetHighlighted(bool active){if(guidanceVisual)guidanceVisual.SetActive(active);}
 }
}

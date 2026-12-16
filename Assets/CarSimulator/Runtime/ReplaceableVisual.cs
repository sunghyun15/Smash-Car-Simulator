using UnityEngine;
namespace CarSimulator {
 [DisallowMultipleComponent]
 public sealed class ReplaceableVisual:MonoBehaviour {
  [Tooltip("외형 에셋을 이 슬롯에 넣습니다. 충돌과 게임 설정은 상위 루트에 있습니다.")]
  public GameObject replacementPrefab;
  public Transform originalVisual;
  public Vector3 localOffset;
  public Vector3 localEulerAngles;
  public Vector3 localScale=Vector3.one;
  [SerializeField, HideInInspector] GameObject instance;
  [SerializeField, HideInInspector] GameObject appliedPrefab;
  void Start(){if(replacementPrefab&&(!instance||appliedPrefab!=replacementPrefab))Apply();}
  [ContextMenu("Apply replacement visual")]
  public void Apply(){if(instance){if(Application.isPlaying)Destroy(instance);else DestroyImmediate(instance);instance=null;}appliedPrefab=replacementPrefab;if(originalVisual)originalVisual.gameObject.SetActive(!replacementPrefab);if(!replacementPrefab)return;instance=Instantiate(replacementPrefab,originalVisual?originalVisual.parent:transform);instance.name="Replacement visual";instance.transform.localPosition=localOffset;instance.transform.localRotation=Quaternion.Euler(localEulerAngles);instance.transform.localScale=localScale;foreach(var c in instance.GetComponentsInChildren<Collider>(true))c.enabled=false;foreach(var rb in instance.GetComponentsInChildren<Rigidbody>(true)){rb.isKinematic=true;rb.detectCollisions=false;}}
 }
}

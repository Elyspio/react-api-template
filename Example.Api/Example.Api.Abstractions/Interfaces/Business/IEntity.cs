
namespace Example.Api.Abstractions.Interfaces.Business;

/// <summary>
///     IEntity interface that represents an entity with a unique identifier.
/// </summary>
public interface IEntity
{
	/// <summary>
	///     Unique identifier of the entity.
	/// </summary>
	public Guid Id { get; set; }
}